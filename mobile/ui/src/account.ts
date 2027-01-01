/** Đăng nhập và đồng bộ dấu trang với tài khoản, cùng máy chủ với bản máy tính. */
import type { SyncState } from '../../../shared/sync/api';
import { SyncBusyError, syncOnce } from '../../../shared/sync/engine';
import { parseServer, SupabaseClient, SyncError, type AuthSession } from '../../../shared/sync/supabase';
import { nativeFetch } from './http';
import { link, syncStore, type Library } from './library';
import { native } from './native';

declare const __SYNC_SERVER__: { url: string; key: string };

const CHANGE_DELAY_MS = 2_000;
const EVERY_MS = 5 * 60_000;
const STALE_MS = 30_000;
const REFRESH_EARLY_MS = 60_000;
class Stopped extends Error {}

export type AccountState = Pick<SyncState, 'email' | 'status' | 'lastSyncedAt' | 'error'>;
export const SIGNED_OUT: AccountState = { email: null, status: 'signed-out', lastSyncedAt: null, error: null };

interface Host {
  library(): Library;
  setLibrary(library: Library): void;
  show(state: AccountState): void;
}

export class Account {
  private auth: AuthSession | null = null;
  private state = SIGNED_OUT;
  private timer = 0;
  private lastTriedAt = 0;
  private running: Promise<void> | null = null;
  private refreshing: Promise<AuthSession> | null = null;
  private again = false;
  private readonly client = (() => {
    try {
      return new SupabaseClient(parseServer(__SYNC_SERVER__.url, __SYNC_SERVER__.key), nativeFetch);
    } catch {
      return null;
    }
  })();
  readonly available = this.client !== null;

  constructor(private readonly host: Host) {
    window.setInterval(() => void this.run(), EVERY_MS);
  }

  /** Đọc phiên đã cất từ lần trước rồi đồng bộ. */
  async open(): Promise<void> {
    const text = await native('secretRead', { name: 'sync' }).catch(() => null);
    if (!text || !this.client || this.auth) return;
    try {
      const saved = JSON.parse(text) as { server: string; auth: AuthSession };
      if (saved.server !== this.client.config.url) return;
      this.auth = saved.auth;
    } catch {
      return;
    }
    this.update({ status: 'waiting' });
    await this.run();
  }

  /** Email chưa có tài khoản thì tài khoản được tạo luôn. `confirm`: máy chủ đã gửi mã tới email. */
  async signIn(email: string, password: string): Promise<'signed-in' | 'confirm'> {
    const auth = await this.need().signInOrUp(email, password);
    return auth ? this.begin(auth) : 'confirm';
  }
  /** Máy chủ gửi được thư thì mới đăng nhập bằng mã được. */
  mailReady(): Promise<boolean> {
    return this.client?.methods().then(({ code }) => code, () => false) ?? Promise.resolve(false);
  }
  sendCode(email: string): Promise<void> {
    return this.need().sendCode(email);
  }
  async signInWithCode(email: string, code: string): Promise<'signed-in'> {
    return this.begin(await this.need().signInWithCode(email, code));
  }

  /** Dấu trang và sổ ghi nhớ vẫn còn trên máy, để đăng nhập lại cùng tài khoản thì gộp đúng. */
  async signOut(): Promise<void> {
    const { auth } = this;
    if (!auth) return;
    this.forget('signed-out', null);
    await this.need().signOut(auth).catch(() => undefined);
  }

  /** Dấu trang vừa đổi: chờ một chút để gộp các thay đổi liền nhau. */
  schedule(): void {
    if (!this.auth) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.run(), CHANGE_DELAY_MS);
  }
  /** Quay lại ứng dụng: lấy ngay những gì vừa lưu ở máy khác. */
  refresh(): void {
    if (Date.now() - this.lastTriedAt > STALE_MS) void this.run();
  }

  /** Không bao giờ ném lỗi. Gọi khi đang chạy thì chạy thêm đúng một lượt nữa. */
  run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    if (!this.auth) return Promise.resolve();
    this.running = (async () => {
      do {
        this.again = false;
        await this.cycle();
      } while (this.again && this.auth);
    })().finally(() => { this.running = null; });
    return this.running;
  }

  private async cycle(): Promise<void> {
    clearTimeout(this.timer);
    this.lastTriedAt = Date.now();
    this.update({ status: 'syncing' });
    const owner = this.auth?.userId;
    /** Đăng xuất hay đổi tài khoản giữa chừng thì không ghi gì thêm vào máy. */
    const stillMine = (): void => { if (!this.auth || this.auth.userId !== owner) throw new Stopped(); };
    try {
      const store = syncStore(() => { stillMine(); return this.host.library(); }, (library) => this.host.setLibrary(library));
      await syncOnce(store, this.need().bookmarks(async () => { stillMine(); return (await this.validSession()).accessToken; }));
      this.update({ status: 'synced', error: null, lastSyncedAt: Date.now() });
    } catch (error) {
      if (error instanceof Stopped || !this.auth) return;
      if (error instanceof SyncError && error.kind === 'signed-out') return this.forget('expired', error.message);
      const known = error instanceof SyncError || error instanceof SyncBusyError;
      if (!known) console.error('[webcrm] Đồng bộ không xong:', error);
      this.update({ status: 'waiting', error: known ? error.message : 'Đồng bộ gặp lỗi. WebCRM sẽ thử lại sau.' });
    }
  }

  private async begin(auth: AuthSession): Promise<'signed-in'> {
    // Lượt đồng bộ của tài khoản trước phải dừng hẳn rồi mới đổi dấu trang.
    this.auth = null;
    await this.running;
    this.host.setLibrary(link(this.host.library(), `${this.need().config.url}#${auth.userId}`));
    this.keep(auth);
    this.update({ status: 'syncing', lastSyncedAt: null, error: null });
    await this.run();
    return 'signed-in';
  }

  /** Mã làm mới chỉ dùng được một lần, nên mọi nơi cần nó phải chờ chung một yêu cầu. */
  private validSession(): Promise<AuthSession> {
    const { auth } = this;
    if (!auth) return Promise.reject(new Stopped());
    if (auth.expiresAt - Date.now() > REFRESH_EARLY_MS) return Promise.resolve(auth);
    this.refreshing ??= this.need().refresh(auth).then((next) => {
      if (this.auth !== auth) throw new Stopped();
      this.keep(next);
      return next;
    }).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  private need(): SupabaseClient {
    if (!this.client) throw new Error('Bản này chưa có máy chủ đồng bộ.');
    return this.client;
  }
  /** Không cất được thì lần mở sau phải đăng nhập lại. */
  private keep(auth: AuthSession): void {
    this.auth = auth;
    native('secretWrite', { name: 'sync', text: JSON.stringify({ server: this.need().config.url, auth }) }).catch((error: unknown) => console.error('[webcrm] Không cất được phiên đăng nhập:', error));
  }
  private forget(status: 'signed-out' | 'expired', error: string | null): void {
    this.auth = null;
    clearTimeout(this.timer);
    native('secretWrite', { name: 'sync', text: null }).catch(() => undefined);
    this.update({ status, error, lastSyncedAt: null });
  }
  private update(changes: Partial<AccountState>): void {
    this.state = { ...this.state, ...changes, email: this.auth?.email ?? null };
    this.host.show(this.state);
  }
}
