import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, safeStorage, session } from 'electron';
import type { LibraryTopic } from '../../shared/library';
import type { Provider, SignInMethods, SignInResult, SyncState } from '../../shared/sync/api';
import { SyncBusyError, syncOnce } from '../../shared/sync/engine';
import { parseServer, SupabaseClient, SyncError, type AuthSession, type ServerConfig } from '../../shared/sync/supabase';
import type { ProfileStore } from '../database';
import { signInWithBrowser } from './browser-sign-in';
import { AccountPhotos } from './account-photo';
import { openOutside } from './tools/other-browser';
import type { ProfileContext } from './data-port';

const CHANGE_DELAY_MS = 2_000;
const EVERY_MS = 5 * 60_000;
/** Quay lại cửa sổ sau khoảng này thì hỏi máy chủ ngay, để thấy những gì vừa lưu ở máy khác. */
const STALE_MS = 30_000;
const REFRESH_EARLY_MS = 60_000;
const SESSION_KEY = 'sync.session';
const SERVER_KEY = 'sync.server';

/** Máy chủ đi kèm bản cài nằm ở "syncServer" trong package.json. Chỉ chứa địa chỉ và khóa công khai. */
function builtinServer(): ServerConfig | null {
  try {
    const { syncServer } = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { syncServer?: { url?: unknown; key?: unknown } };
    return syncServer?.url ? parseServer(syncServer.url, syncServer.key) : null;
  } catch (error) {
    console.error('[webcrm] Máy chủ đồng bộ trong package.json không dùng được:', error instanceof Error ? error.message : '');
    return null;
  }
}

export interface Newcomer {
  email: string;
  /** Tài khoản, dạng dùng để so với SyncRepository.account(). */
  account: string;
  /** Hồ sơ này đã thuộc về một tài khoản khác. */
  taken: boolean;
}
/** Chọn hồ sơ cho một tài khoản chưa gắn với hồ sơ đang mở; null là hủy đăng nhập. */
export type ChoosePlace = (newcomer: Newcomer) => Promise<ProfileSync | null>;

/** Việc làm khi một tài khoản chưa từng có dấu trang nào được đăng nhập. */
export interface NewAccount {
  /** Tự lấy dấu trang có sẵn của đúng email này; trả về tên những nơi đã lấy. */
  fill(store: ProfileStore, email: string): string[];
  /** Không có nơi nào chắc chắn là của email này: hỏi người dùng. Chỉ gọi ngay sau khi họ đăng nhập. */
  ask(profileId: string, email: string): void;
}

/** Mỗi hồ sơ đăng nhập và đồng bộ riêng. Phiên riêng tư không bao giờ có ở đây. */
export class SyncManager {
  private readonly builtin = builtinServer();
  private readonly profiles = new Map<string, ProfileSync>();
  private readonly timer = setInterval(() => this.profiles.forEach((p) => void p.run()), EVERY_MS).unref();

  constructor(private readonly onChanged: (topic: LibraryTopic) => void, private readonly newAccount: NewAccount) {}

  open(profile: ProfileContext): void {
    const sync = new ProfileSync(profile.id, profile.store, this.builtin, this.onChanged, this.newAccount);
    this.profiles.set(profile.id, sync);
    void sync.run();
  }

  of(profileId: string): ProfileSync {
    const sync = this.profiles.get(profileId);
    if (!sync) throw new Error('Hồ sơ chưa được mở.');
    return sync;
  }

  changed(profileId: string): void {
    this.profiles.get(profileId)?.schedule();
  }

  refresh(): void {
    this.profiles.forEach((p) => p.refresh());
  }

  close(profileId: string): void {
    this.profiles.get(profileId)?.dispose();
    this.profiles.delete(profileId);
  }

  closeAll(): void {
    clearInterval(this.timer);
    for (const id of [...this.profiles.keys()]) this.close(id);
  }
}

export class ProfileSync {
  private server: ServerConfig | null;
  private auth: AuthSession | null = null;
  private status: SyncState['status'] = 'signed-out';
  private error: string | null = null;
  private lastSyncedAt: number | null = null;
  private lastTriedAt = 0;
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private refreshing: Promise<AuthSession> | null = null;
  private again = false;
  private disposed = false;

  /** Kết quả tìm dấu trang cho tài khoản mới; null là chưa tìm trong lần chạy này. */
  private filled: string[] | null = null;
  /** Đang chờ người dùng đăng nhập trong trình duyệt của máy. */
  private waiting: AbortController | null = null;
  private readonly photos: AccountPhotos;
  /** Tài khoản đã được tìm ảnh trong lần chạy này. */
  private photoOf: string | null = null;

  constructor(
    private readonly profileId: string, private readonly store: ProfileStore, private readonly builtin: ServerConfig | null,
    private readonly onChanged: (topic: LibraryTopic) => void, private readonly newAccount: NewAccount
  ) {
    this.photos = new AccountPhotos(store.settings);
    this.server = builtin ?? this.savedServer();
    const saved = this.server ? this.savedSession(this.server) : null;
    if (!saved) return;
    this.auth = saved;
    this.status = 'waiting';
  }

  state(): SyncState {
    return {
      server: this.server && { url: this.server.url, builtin: this.builtin !== null },
      email: this.auth?.email ?? null, status: this.status, lastSyncedAt: this.lastSyncedAt, error: this.error,
      photo: this.auth && this.photos.of(this.auth.email), filledFrom: this.filled ?? []
    };
  }

  /** Email chưa có tài khoản thì tài khoản được tạo luôn. `confirm`: máy chủ đã gửi mã xác nhận tới email. */
  async signIn(email: string, password: string, choose: ChoosePlace): Promise<SignInResult | 'confirm'> {
    const client = this.client();
    const auth = await client.signInOrUp(email, password);
    return auth ? this.begin(client, auth, choose) : 'confirm';
  }

  /** Lỗi mạng ở đây không đáng báo: người dùng sẽ thấy khi bấm đăng nhập. */
  async methods(): Promise<SignInMethods> {
    const only: SignInMethods = { password: true, code: false, google: false, microsoft: false };
    return this.server ? this.client().methods().catch(() => only) : only;
  }

  async signInWith(provider: Provider, choose: ChoosePlace): Promise<SignInResult> {
    this.cancelSignIn();
    const waiting = new AbortController();
    this.waiting = waiting;
    const client = this.client();
    const { code, verifier } = await signInWithBrowser(
      (redirect, challenge) => client.providerAddress(provider, redirect, challenge), openOutside, waiting.signal
    );
    return this.begin(client, await client.signInWithProvider(code, verifier), choose);
  }

  cancelSignIn(): void {
    this.waiting?.abort();
    this.waiting = null;
  }

  sendCode(email: string): Promise<void> {
    return this.client().sendCode(email);
  }

  async signInWithCode(email: string, code: string, choose: ChoosePlace): Promise<SignInResult> {
    const client = this.client();
    return this.begin(client, await client.signInWithCode(email, code), choose);
  }

  /** Dấu trang trên máy vẫn còn. Sổ ghi nhớ cũng còn, để đăng nhập lại cùng tài khoản thì gộp đúng. */
  async signOut(): Promise<void> {
    const auth = this.auth;
    if (!auth) return;
    const client = this.client();
    this.forgetSession('signed-out', null);
    // Không có mạng thì phiên trên máy chủ tự hết hạn; máy này đã quên khóa của nó.
    await client.signOut(auth).catch(() => undefined);
  }

  /** null: bỏ ảnh đã chọn. */
  async setPhoto(file: string | null): Promise<void> {
    if (!this.auth) throw new Error('Hãy đăng nhập trước khi chọn ảnh.');
    if (file) this.photos.choose(this.auth.email, file);
    else {
      this.photos.forget();
      await this.photos.find(this.auth.email, this.auth.photoUrl);
    }
    this.update({});
  }

  /** Không chờ: ảnh đến sau không được làm chậm việc đồng bộ dấu trang. */
  private lookForPhoto(auth: AuthSession): void {
    if (this.photoOf === auth.userId) return;
    this.photoOf = auth.userId;
    void this.photos.find(auth.email, auth.photoUrl).then((found) => { if (found) this.update({}); });
  }

  setServer(url: string, key: string): void {
    if (this.builtin) throw new Error('Bản cài này đã có sẵn máy chủ đồng bộ.');
    if (this.auth) throw new Error('Hãy đăng xuất trước khi đổi máy chủ.');
    this.server = url.trim() ? parseServer(url, key) : null;
    if (this.server) this.store.settings.set(SERVER_KEY, this.server);
    else this.store.settings.reset(SERVER_KEY);
    this.update({ error: null });
  }

  /** Dấu trang vừa đổi: chờ một chút để gộp các thay đổi liền nhau. */
  schedule(): void {
    if (!this.auth || this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), CHANGE_DELAY_MS);
  }

  refresh(): void {
    if (Date.now() - this.lastTriedAt > STALE_MS) void this.run();
  }

  /** Không bao giờ ném lỗi; kết quả nằm trong state(). Gọi khi đang chạy thì chạy thêm đúng một lượt nữa. */
  run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    if (!this.auth || this.disposed) return Promise.resolve();
    this.running = (async () => {
      do {
        this.again = false;
        await this.cycle();
      } while (this.again && this.auth && !this.disposed);
    })().finally(() => (this.running = null));
    return this.running;
  }

  dispose(): void {
    this.disposed = true;
    this.cancelSignIn();
    if (this.timer) clearTimeout(this.timer);
  }

  private async cycle(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.lastTriedAt = Date.now();
    this.update({ status: 'syncing' });
    const owner = this.auth;
    if (owner) this.lookForPhoto(owner);
    /** Đăng xuất, đổi tài khoản hay xóa hồ sơ giữa chừng thì không ghi gì thêm vào máy. */
    const stillMine = (): void => {
      if (this.disposed || !this.auth || this.auth.userId !== owner?.userId) throw new Stopped();
    };
    try {
      const client = this.client();
      const server = client.bookmarks(async () => {
        stillMine();
        return (await this.validSession(client)).accessToken;
      });
      const { sync } = this.store;
      const unused = sync.cursor() === 0;
      let arrived = 0;
      await syncOnce({
        cursor: () => { stillMine(); return sync.cursor(); },
        merge: (rows, cursor) => { stillMine(); arrived += rows.length; return sync.merge(rows, cursor); },
        pushed: (items, seq) => { stillMine(); sync.pushed(items, seq); }
      }, server, () => this.onChanged('bookmarks'));
      // Cả người đã đăng nhập từ bản cũ mà thanh dấu trang vẫn trống.
      if (this.filled === null && ((unused && arrived === 0) || this.store.bookmarks.count() === 0)) {
        this.filled = this.newAccount.fill(this.store, owner!.email);
        if (this.filled.length) {
          this.onChanged('bookmarks');
          this.again = true; // Gửi những trang vừa lấy lên tài khoản.
        }
      }
      this.lastSyncedAt = Date.now();
      this.update({ status: 'synced', error: null });
    } catch (error) {
      if (error instanceof Stopped || this.disposed || !this.auth) return;
      if (error instanceof SyncError && error.kind === 'signed-out') return this.forgetSession('expired', error.message);
      const known = error instanceof SyncError || error instanceof SyncBusyError;
      if (!known) console.error('[webcrm] Đồng bộ không xong:', error);
      this.update({ status: 'waiting', error: known ? error.message : 'Đồng bộ gặp lỗi. WebCRM sẽ thử lại sau.' });
    }
  }

  /** Một hồ sơ chỉ thuộc về một tài khoản: dấu trang của hai tài khoản không bao giờ nằm chung một chỗ. */
  private async begin(client: SupabaseClient, auth: AuthSession, choose: ChoosePlace): Promise<SignInResult> {
    const account = `${client.config.url}#${auth.userId}`;
    const current = this.store.sync.account();
    let place: ProfileSync | null = this;
    if (current !== account) {
      try {
        place = await choose({ email: auth.email, account, taken: current !== null });
      } catch (error) {
        await client.signOut(auth).catch(() => undefined);
        throw error;
      }
    }
    if (!place || place.disposed) {
      await client.signOut(auth).catch(() => undefined);
      throw new Error('Đã hủy đăng nhập.');
    }
    await place.accept(client.config, account, auth);
    return place === this ? 'signed-in' : 'elsewhere';
  }

  private async accept(server: ServerConfig, account: string, auth: AuthSession): Promise<void> {
    if (!this.builtin) {
      this.server = server;
      this.store.settings.set(SERVER_KEY, server);
    }
    this.store.sync.link(account);
    this.keep(auth);
    this.lastSyncedAt = null;
    this.filled = null;
    await this.run();
    // Đã tìm mà không thấy nơi nào của đúng email này, và chưa có trang nào.
    if (this.filled && this.store.bookmarks.count() === 0) this.newAccount.ask(this.profileId, auth.email);
  }

  /** Mã làm mới chỉ dùng được một lần, nên mọi nơi cần nó phải chờ chung một yêu cầu. */
  private validSession(client: SupabaseClient): Promise<AuthSession> {
    const auth = this.auth;
    if (!auth) return Promise.reject(new Stopped());
    if (auth.expiresAt - Date.now() > REFRESH_EARLY_MS) return Promise.resolve(auth);
    this.refreshing ??= client.refresh(auth)
      .then((next) => {
        if (this.auth !== auth || this.disposed) throw new Stopped();
        this.keep(next);
        return next;
      })
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  private client(): SupabaseClient {
    if (!this.server) throw new Error('Chưa có máy chủ đồng bộ.');
    // Không có "persist:" nên không ghi gì xuống đĩa và tách khỏi cookie của mọi hồ sơ.
    const network = session.fromPartition('webcrm-sync');
    return new SupabaseClient(this.server, (url, init) => network.fetch(url, { ...init, credentials: 'omit', cache: 'no-store', redirect: 'error' }));
  }

  private keep(auth: AuthSession): void {
    this.auth = auth;
    // Máy không có nơi giữ khóa thì không ghi phiên xuống đĩa; lần mở sau phải đăng nhập lại.
    if (!safeStorage.isEncryptionAvailable()) return this.store.settings.reset(SESSION_KEY);
    const sealed = safeStorage.encryptString(JSON.stringify({ server: this.server?.url, auth })).toString('base64');
    this.store.settings.set(SESSION_KEY, sealed);
  }

  private savedSession(server: ServerConfig): AuthSession | null {
    const sealed = this.store.settings.get<unknown>(SESSION_KEY, null);
    if (typeof sealed !== 'string') return null;
    try {
      const saved = JSON.parse(safeStorage.decryptString(Buffer.from(sealed, 'base64'))) as { server: string; auth: AuthSession };
      return saved.server === server.url ? saved.auth : null;
    } catch {
      return null; // Khóa của hệ điều hành đã đổi: đăng nhập lại.
    }
  }

  private savedServer(): ServerConfig | null {
    const saved = this.store.settings.get<{ url?: unknown; key?: unknown } | null>(SERVER_KEY, null);
    try {
      return saved && parseServer(saved.url, saved.key);
    } catch {
      return null;
    }
  }

  private forgetSession(status: 'signed-out' | 'expired', error: string | null): void {
    this.auth = null;
    this.lastSyncedAt = null;
    if (this.timer) clearTimeout(this.timer);
    this.store.settings.reset(SESSION_KEY);
    this.update({ status, error });
  }

  private update(changes: { status?: SyncState['status']; error?: string | null }): void {
    if (changes.status) this.status = changes.status;
    if (changes.error !== undefined) this.error = changes.error;
    if (!this.disposed) this.onChanged('sync');
  }
}

class Stopped extends Error {}
