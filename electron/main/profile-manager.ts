import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { app, type WebContents } from 'electron';
import { WebCrmData, type PrivateSession, type Profile } from '../database';
import type { LibraryTopic } from '../../shared/library';
import { AVATARS, type Avatar, type ProfileInfo } from '../../shared/privacy';
import { ExtensionAdBlocker, PrivateAdBlocker, type AdBlocker } from './adblock/ad-blocker';
import type { AdLists } from './adblock/ad-lists';
import type { ProfileContext } from './data-port';
import type { DownloadRecord } from '../database';
import { DownloadTracker, type DownloadView } from './download-tracker';
import type { ExtensionBrowser } from './extensions/host';
import { ExtensionManager } from './extensions/manager';
import type { PermissionManager } from './permission-manager';
import { PendingCleanup } from './pending-cleanup';
import { PreferenceStore } from './preferences';
import type { SessionManager } from './session-manager';
import { SqliteProfileData } from './sqlite-data';

export interface ProfileEvents {
  onChanged(topic: LibraryTopic): void;
  /** Hồ sơ thường vừa được mở lần đầu trong lần chạy này. */
  onOpened(profile: ProfileContext): void;
  /** Sắp xóa hồ sơ: dừng mọi việc còn dùng tới dữ liệu của nó. */
  onRemoving(id: string): void;
  onDownloaded(profile: ProfileContext, download: DownloadView): void;
  onDownloadStarted(contents: WebContents): void;
  /** File đi qua một trang nguy hiểm thì không được tải. */
  refusesDownload(profile: ProfileContext, urls: string[]): boolean;
  /** Video tải bằng công cụ riêng. */
  media: {
    handles(record: DownloadRecord): boolean;
    restart(profile: ProfileContext, record: DownloadRecord): void;
    discard(record: DownloadRecord): void;
  };
  /** Cửa sổ và tab mà tiện ích của hồ sơ được thấy. */
  browserFor(profile: () => ProfileContext): ExtensionBrowser;
}

const toInfo = ({ id, name, avatar }: Profile): ProfileInfo => ({
  id, name, avatar: AVATARS.includes(avatar as Avatar) ? (avatar as Avatar) : 'user'
});

/** Không mở được dữ liệu thì dùng một file tạm, để người dùng vẫn duyệt web được. */
function openData(path: string): { data: WebCrmData; problem: string | null } {
  try {
    const data = WebCrmData.open(path);
    const problem = data.corruptFileKeptAt
      ? `File dữ liệu cũ bị hỏng. WebCRM đã tạo file mới và giữ file cũ tại: ${data.corruptFileKeptAt}`
      : null;
    return { data, problem };
  } catch (error) {
    console.error('[webcrm] Không mở được dữ liệu:', error);
    return {
      data: WebCrmData.open(join(mkdtempSync(join(tmpdir(), 'webcrm-')), 'tam.db')),
      problem: `${error instanceof Error ? error.message : String(error)}\nDữ liệu cũ vẫn còn nguyên, nhưng những gì bạn làm trong lần mở này sẽ không được giữ lại.`
    };
  }
}

/** Bản sao lưu người dùng đã chọn, đợi lần mở ứng dụng này mới thay vào, khi chưa nơi nào dùng dữ liệu cũ. */
const waitingRestore = (path: string): string => `${path}.restore`;

function applyRestore(data: WebCrmData, path: string): string | null {
  const waiting = waitingRestore(path);
  if (!existsSync(waiting)) return null;
  try {
    const keptAt = data.restore(waiting);
    return `Đã khôi phục dữ liệu từ bản sao lưu. Dữ liệu trước đó được giữ tại: ${keptAt}`;
  } catch (error) {
    console.error('[webcrm] Không khôi phục được:', error);
    return `Không khôi phục được bản sao lưu, dữ liệu hiện tại vẫn còn nguyên. ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    rmSync(waiting, { force: true });
  }
}

/** Mở, tạo, xóa hồ sơ và phiên riêng tư. Mỗi hồ sơ có session, kho dữ liệu và bộ tải xuống riêng. */
export class ProfileManager {
  readonly problem: string | null;
  /** Kết quả của việc khôi phục được yêu cầu ở lần mở trước. */
  readonly restored: string | null;
  private data: WebCrmData;
  private opened = new Map<string, ProfileContext>();
  /** Mỗi hồ sơ có tối đa một phiên riêng tư; mọi cửa sổ riêng tư của nó dùng chung. */
  private privates = new Map<ProfileContext, { context: ProfileContext; session: PrivateSession }>();
  private pending = new PendingCleanup(app.getPath('userData'));

  constructor(private path: string, private sessions: SessionManager, private permissions: PermissionManager, private events: ProfileEvents, private ads: AdLists) {
    this.pending.run();
    ({ data: this.data, problem: this.problem } = openData(path));
    // Đang dùng file tạm thì giữ yêu cầu lại cho lần mở sau.
    this.restored = this.data.path === path ? applyRestore(this.data, path) : null;
  }

  list(): ProfileInfo[] {
    return this.data.profiles.list().map(toInfo);
  }

  backup(target: string): void {
    this.data.backup(target);
  }

  /** Kiểm tra file rồi để dành cho lần mở ứng dụng kế tiếp. Báo lỗi nếu file không dùng được. */
  restoreOnNextStart(source: string): void {
    WebCrmData.prepareRestore(source, waitingRestore(this.path));
  }

  last(): ProfileContext {
    return this.get(this.data.profiles.lastUsed().id);
  }

  get(id: string): ProfileContext {
    const existing = this.opened.get(id);
    if (existing) return existing;
    const profile = this.data.profiles.get(id);
    const store = this.data.forProfile(id);
    const context = this.createContext(toInfo(profile), profile.partition, store, new PreferenceStore(store.settings), false);
    this.opened.set(id, context);
    this.events.onOpened(context);
    return context;
  }

  /** Mọi hồ sơ và phiên riêng tư đang chạy, kể cả khi không còn cửa sổ. */
  get active(): ProfileContext[] {
    return [...this.opened.values(), ...[...this.privates.values()].map((p) => p.context)];
  }

  touch(profile: ProfileContext): void {
    if (!profile.isPrivate) this.data.profiles.touch(profile.id);
  }

  /** Hồ sơ trên máy này đã gắn với tài khoản đồng bộ, kể cả khi đã đăng xuất. */
  ownedBy(account: string): string | null {
    return this.data.profiles.list().find(({ id }) => this.data.forProfile(id).sync.account() === account)?.id ?? null;
  }

  /** Hồ sơ khác trên máy có dấu trang chưa thuộc tài khoản nào. Dấu trang của tài khoản khác không bao giờ có ở đây. */
  unowned(except: string): { id: string; name: string; count: number }[] {
    return this.data.profiles.list().flatMap(({ id, name }) => {
      if (id === except) return [];
      const { sync, bookmarks } = this.data.forProfile(id);
      const count = bookmarks.count();
      return sync.account() === null && count > 0 ? [{ id, name, count }] : [];
    });
  }

  create(name: string, avatar: Avatar): ProfileContext {
    return this.get(this.data.profiles.create({ name, avatar }).id);
  }

  update(id: string, name: string, avatar: Avatar): void {
    const info = toInfo(this.data.profiles.update(id, { name, avatar }));
    for (const context of this.active) {
      if (context.id === id) Object.assign(context, { name: info.name, avatar: info.avatar });
    }
  }

  /** Cài đặt mới có tác dụng ngay, kể cả với phiên riêng tư đang mở của hồ sơ. */
  applyPreferences(profile: ProfileContext): void {
    const owner = this.normal(profile);
    for (const context of [owner, this.privates.get(owner)?.context]) {
      if (context) this.applyTo(context);
    }
  }

  private applyTo({ partition, prefs, isPrivate, adblock }: ProfileContext): void {
    const session = this.sessions.getProfileSession(partition);
    this.sessions.applyPreferences(session, prefs.all());
    if (isPrivate) this.sessions.setPrivateHeaders(session, prefs.get('privacy.doNotTrack'));
    void adblock.apply(prefs.all());
  }

  /** Hồ sơ thường đứng sau một cửa sổ riêng tư. */
  normal(profile: ProfileContext): ProfileContext {
    return profile.isPrivate ? this.get(profile.id) : profile;
  }

  privateFor(profile: ProfileContext): ProfileContext {
    const owner = this.normal(profile);
    let entry = this.privates.get(owner);
    if (!entry) {
      const session = this.data.beginPrivate(owner.id);
      // Không có "persist:" nên cookie, cache và storage chỉ nằm trong bộ nhớ.
      const context = this.createContext(owner, `incognito-${randomUUID()}`, session.store, owner.prefs, true);
      entry = { context, session };
      this.privates.set(owner, entry);
    }
    return entry.context;
  }

  /** Gọi khi cửa sổ riêng tư cuối cùng đóng. */
  endPrivate(context: ProfileContext): void {
    for (const [owner, entry] of this.privates) {
      if (entry.context !== context) continue;
      this.privates.delete(owner);
      const session = this.sessions.getProfileSession(context.partition);
      context.downloads.dispose();
      context.adblock.dispose();
      entry.session.end();
      void Promise.all([session.clearStorageData(), session.clearCache(), session.clearAuthCache(), session.closeAllConnections()])
        .catch((error: unknown) => console.error('[webcrm] Không dọn hết phiên riêng tư:', error));
    }
  }

  /** Mọi cửa sổ của hồ sơ phải đã đóng. */
  async remove(id: string): Promise<void> {
    this.events.onRemoving(id);
    const context = this.opened.get(id);
    if (context) {
      for (const d of context.downloads.list({ limit: 1000 })) if (d.state !== 'completed') context.downloads.cancel(d.id);
      context.downloads.dispose();
      this.opened.delete(id);
    }
    const { partition } = this.data.deleteProfile(id);
    const session = this.sessions.getProfileSession(partition);
    rmSync(this.extensionFolder(id), { recursive: true, force: true });
    // Chromium còn giữ thư mục đang mở, nên phần vỏ được xóa ở lần khởi động sau.
    this.pending.add('folders', partitionFolder(partition));
    await Promise.all([session.clearStorageData(), session.clearCache(), session.clearAuthCache()]);
  }

  close(): void {
    for (const { context } of [...this.privates.values()]) this.endPrivate(context);
    // Chromium xóa file tải dở khi thoát; dispose() giữ lại để lần sau tải tiếp.
    for (const { downloads } of this.opened.values()) downloads.dispose();
    this.data.close();
  }

  private createContext(info: ProfileInfo, partition: string, store: ProfileContext['store'], prefs: PreferenceStore, isPrivate: boolean): ProfileContext {
    const session = this.sessions.getProfileSession(partition);
    this.permissions.attach(session, store, prefs);
    const announced = new Set<number>();
    const downloads = new DownloadTracker({
      session, store, defaultDirectory: app.getPath('downloads'),
      onChange: (download) => {
        this.events.onChanged('downloads');
        if (download.state !== 'completed' || announced.has(download.id)) return;
        announced.add(download.id);
        this.events.onDownloaded(context, download);
      },
      refuses: (urls) => this.events.refusesDownload(context, urls),
      onRemove: () => this.events.onChanged('downloads'),
      external: {
        handles: (record) => this.events.media.handles(record),
        restart: (record) => this.events.media.restart(context, record),
        discard: (record) => this.events.media.discard(record)
      }
    });
    session.on('will-download', (_e, _item, contents) => {
      if (contents) this.events.onDownloadStarted(contents);
    });
    const adblock: AdBlocker = isPrivate
      ? new PrivateAdBlocker(session, this.ads, join(app.getPath('userData'), 'ad-blocker-private', `${info.id}.js`))
      : new ExtensionAdBlocker(session, this.ads);
    const context: ProfileContext = {
      id: info.id, name: info.name, avatar: info.avatar, partition, isPrivate, data: new SqliteProfileData(store), store, downloads, prefs, adblock, extensions: null
    };
    if (!isPrivate) {
      this.sessions.guardFetch(session);
      context.extensions = new ExtensionManager({
        session, store, directory: this.extensionFolder(info.id),
        browser: this.events.browserFor(() => context)
      });
    }
    this.applyTo(context);
    return context;
  }

  private extensionFolder(id: string): string {
    return join(app.getPath('userData'), 'extensions', id);
  }

  /**
   * Chromium giữ mức thu phóng kèm tên website và không có lệnh xóa khi đang chạy,
   * nên việc này được ghi lại để làm ở lần mở ứng dụng kế tiếp.
   */
  forgetZoomLater(profile: ProfileContext): void {
    if (!profile.isPrivate) this.pending.add('zoom', partitionFolder(profile.partition));
  }
}

const partitionFolder = (partition: string): string => partition.replace(/^persist:/, '');
