import { existsSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync } from './sqlite';
import { exportBookmarks, importBookmarks, type ImportResult } from './bookmark-html';
import { APPLICATION_ID, Database, moveDatabase } from './db';
import { DataError, toDataError } from './errors';
import type { ProfileContext } from './profile-context';
import { BookmarksRepository } from './repositories/bookmarks';
import { DownloadsRepository } from './repositories/downloads';
import { HistoryRepository } from './repositories/history';
import { PasswordsRepository } from './repositories/passwords';
import { PermissionsRepository } from './repositories/permissions';
import { ProfilesRepository, type Profile } from './repositories/profiles';
import { SearchEnginesRepository } from './repositories/search-engines';
import { SessionsRepository } from './repositories/sessions';
import { SettingsRepository } from './repositories/settings';
import { SiteIconsRepository } from './repositories/site-icons';
import { SyncRepository } from './repositories/sync';
import { ShortcutsRepository } from './repositories/shortcuts';

export * from './errors';
export * from './repositories/bookmarks';
export * from './repositories/downloads';
export * from './repositories/history';
export * from './repositories/passwords';
export * from './repositories/permissions';
export * from './repositories/profiles';
export * from './repositories/search-engines';
export * from './repositories/sessions';
export * from './repositories/settings';
export * from './repositories/shortcuts';
export * from './repositories/sync';
export type { ImportResult } from './bookmark-html';

/** Toàn bộ dữ liệu của một hồ sơ, hoặc của một phiên ẩn danh. */
export class ProfileStore {
  readonly profileId: string;
  readonly isPrivate: boolean;
  readonly bookmarks: BookmarksRepository;
  readonly history: HistoryRepository;
  readonly downloads: DownloadsRepository;
  readonly sessions: SessionsRepository;
  readonly settings: SettingsRepository;
  readonly passwords: PasswordsRepository;
  readonly permissions: PermissionsRepository;
  readonly searchEngines: SearchEnginesRepository;
  readonly shortcuts: ShortcutsRepository;
  readonly siteIcons: SiteIconsRepository;
  readonly sync: SyncRepository;
  readonly #ctx: ProfileContext;

  /** `volatile` là nơi giữ những gì phiên ẩn danh không được ghi xuống đĩa. */
  constructor(ctx: ProfileContext, volatile: ProfileContext | null) {
    const traces = volatile ?? ctx;
    this.profileId = ctx.profileId;
    this.isPrivate = volatile !== null;
    this.#ctx = ctx;
    this.bookmarks = new BookmarksRepository(ctx);
    this.settings = new SettingsRepository(ctx);
    this.searchEngines = new SearchEnginesRepository(ctx);
    this.shortcuts = new ShortcutsRepository(ctx);
    this.passwords = new PasswordsRepository(ctx);
    this.siteIcons = new SiteIconsRepository(ctx, this.isPrivate);
    this.sync = new SyncRepository(ctx, this.bookmarks);
    this.history = new HistoryRepository(ctx, this.isPrivate);
    this.downloads = new DownloadsRepository(traces);
    this.sessions = new SessionsRepository(traces);
    this.permissions = new PermissionsRepository(traces);
  }

  importBookmarks(html: string): ImportResult {
    return importBookmarks(this.#ctx, this.bookmarks, html);
  }

  exportBookmarks(): string {
    return exportBookmarks(this.bookmarks);
  }
}

export interface PrivateSession {
  store: ProfileStore;
  /** Gọi khi cửa sổ ẩn danh cuối cùng đóng: mọi dữ liệu tạm biến mất. */
  end(): void;
}

export interface WebCrmDataOptions {
  now?: () => number;
}

export class WebCrmData {
  readonly path: string;
  /** Khác null khi file cũ bị hỏng và đã được giữ lại ở đường dẫn này. Nên báo cho người dùng. */
  readonly corruptFileKeptAt: string | null;
  readonly #now: () => number;
  #db: Database;
  #stores = new Map<string, ProfileStore>();
  #profiles: ProfilesRepository;

  private constructor(path: string, options: WebCrmDataOptions) {
    const { db, corruptFileKeptAt } = Database.openOrRecover(path);
    this.path = path;
    this.corruptFileKeptAt = corruptFileKeptAt;
    this.#now = options.now ?? Date.now;
    this.#db = db;
    this.#profiles = new ProfilesRepository(db, this.#now);
    this.#profiles.ensureDefault();
    this.#markStaleDownloads();
  }

  /** `path` thường là join(app.getPath('userData'), 'webcrm.db'). */
  static open(path: string, options: WebCrmDataOptions = {}): WebCrmData {
    return new WebCrmData(path, options);
  }

  get profiles(): ProfilesRepository {
    return this.#profiles;
  }

  forProfile(profileId: string): ProfileStore {
    let store = this.#stores.get(profileId);
    if (!store) {
      this.#profiles.get(profileId); // báo NOT_FOUND nếu hồ sơ không tồn tại
      store = new ProfileStore(this.#context(this.#db, profileId), null);
      this.#stores.set(profileId, store);
    }
    return store;
  }

  /** Xóa hồ sơ. Nơi gọi còn phải xóa cookie và cache của `partition` trả về. */
  deleteProfile(profileId: string): Profile {
    const profile = this.#profiles.delete(profileId);
    this.#stores.delete(profileId);
    return profile;
  }

  /**
   * Dữ liệu cho cửa sổ ẩn danh mở từ một hồ sơ. Lịch sử không được ghi; tải xuống, tab đã đóng,
   * phiên và quyền website chỉ nằm trong bộ nhớ. Dấu trang và cài đặt dùng chung với hồ sơ.
   */
  beginPrivate(profileId: string): PrivateSession {
    const profile = this.#profiles.get(profileId);
    const memory = Database.open(':memory:');
    new ProfilesRepository(memory, this.#now).mirror(profile);
    return {
      store: new ProfileStore(this.#context(this.#db, profileId), this.#context(memory, profileId)),
      end: () => memory.close(),
    };
  }

  /** Sao lưu dữ liệu của mọi hồ sơ ra một file. Không gồm cookie và cache của website. */
  backup(target: string): void {
    this.#db.copyTo(target);
  }

  /**
   * Thay toàn bộ dữ liệu bằng một bản sao lưu. Dữ liệu hiện tại được giữ ở file trả về.
   * Mọi ProfileStore đã lấy trước đó không dùng được nữa: hãy gọi lại forProfile(),
   * đơn giản nhất là khởi động lại ứng dụng.
   */
  restore(source: string): string {
    const incoming = `${this.path}.incoming`;
    const keptAt = `${this.path}.before-restore-${Date.now()}.bak`;
    WebCrmData.prepareRestore(source, incoming);
    try {
      this.#db.copyTo(keptAt);
    } catch (error) {
      removeDatabase(incoming);
      throw error;
    }

    this.#db.close();
    const aside = `${this.path}.replaced`;
    moveDatabase(this.path, aside);
    try {
      renameSync(incoming, this.path);
      this.#db = Database.open(this.path);
    } catch (error) {
      if (existsSync(this.path)) rmSync(this.path);
      moveDatabase(aside, this.path);
      this.#db = Database.open(this.path);
      throw toDataError(error);
    } finally {
      this.#stores.clear();
      this.#profiles = new ProfilesRepository(this.#db, this.#now);
    }
    this.#markStaleDownloads();
    removeDatabase(aside);
    return keptAt;
  }

  /**
   * Chép một bản sao lưu ra `target`, kiểm tra và nâng cấp bản chép; file sao lưu của người dùng không bị đụng tới.
   * Báo lỗi và không để lại gì khi file không dùng được.
   */
  static prepareRestore(source: string, target: string): void {
    assertBackup(source);
    removeDatabase(target);
    try {
      copyBackup(source, target);
      const candidate = Database.open(target);
      try {
        candidate.assertHealthy();
        new ProfilesRepository(candidate, Date.now).ensureDefault();
      } finally {
        candidate.close();
      }
    } catch (error) {
      removeDatabase(target);
      throw error;
    }
  }

  close(): void {
    this.#db.close();
  }

  /** Chưa có lượt tải nào chạy lúc mở file, nên mục "đang tải" đều là của lần chạy trước. */
  #markStaleDownloads(): void {
    for (const { id } of this.#profiles.list()) this.forProfile(id).downloads.markStaleAsInterrupted();
  }

  #context(db: Database, profileId: string): ProfileContext {
    return { db, profileId, now: this.#now };
  }
}

function removeDatabase(path: string): void {
  for (const suffix of ['', '-wal', '-shm']) rmSync(path + suffix, { force: true });
}

function readBackup<T>(source: string, work: (raw: DatabaseSync) => T): T {
  if (!existsSync(source)) throw new DataError('NOT_FOUND', 'Không tìm thấy file sao lưu.');
  let raw: DatabaseSync | undefined;
  try {
    raw = new DatabaseSync(source, { readOnly: true });
    return work(raw);
  } catch (error) {
    throw toDataError(error);
  } finally {
    raw?.close();
  }
}

function assertBackup(source: string): void {
  readBackup(source, (raw) => {
    const row = raw.prepare('PRAGMA application_id').get() as { application_id: number };
    if (row.application_id !== APPLICATION_ID) {
      throw new DataError('VALIDATION', 'File này không phải bản sao lưu của WebCRM.');
    }
  });
}

function copyBackup(source: string, target: string): void {
  readBackup(source, (raw) => raw.prepare('VACUUM INTO ?').run(target));
}
