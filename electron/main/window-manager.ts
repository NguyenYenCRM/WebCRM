import { app, BaseWindow, nativeTheme, type WebContents } from 'electron';
import type { LibraryTopic } from '../../shared/library';
import type { UpdateState, UpdateWay } from '../../shared/update-api';
import type { AiService } from './ai/service';
import type { AdLists } from './adblock/ad-lists';
import { BrowserWindowController } from './browser-window';
import type { ProfileContext, SavedWindow } from './data-port';
import type { PageRequests } from './tools/page-requests';
import { startTabSleeper } from './tools/tab-sleeper';
import type { MediaService } from './media/media-service';
import type { PasswordManager } from './passwords/password-manager';
import type { PermissionManager } from './permission-manager';
import type { SafetyGuard } from './safety/safety-guard';
import type { ProfileManager } from './profile-manager';
import type { SecureDns } from './secure-dns';
import type { SessionManager } from './session-manager';
import type { ShortcutAction } from './shortcuts';
import type { TranslateService } from './translate/translate-service';

const SAVE_DELAY_MS = 800;
const LIBRARY_DELAY_MS = 150;

/** Quản lý mọi cửa sổ, việc lưu phiên của từng hồ sơ và việc thoát ứng dụng. */
export class WindowManager {
  private windows = new Set<BrowserWindowController>();
  private saveTimer: NodeJS.Timeout | null = null;
  /** Hồ sơ có cửa sổ cuối đang đóng: phiên đã lưu không được bị ghi đè bằng danh sách tab vơi dần. */
  private frozen = new Set<ProfileContext>();
  /** Hồ sơ đã đọc phiên cũ trong lần chạy này. */
  private restored = new Set<ProfileContext>();
  private quitting = false;
  private pendingTopics = new Set<LibraryTopic>();

  constructor(
    private sessions: SessionManager,
    private profiles: ProfileManager,
    private permissions: PermissionManager,
    private icon: string,
    private update: () => UpdateState,
    private onBookmarksChanged: (profileId: string) => void,
    private media: MediaService,
    private safety: SafetyGuard,
    private ai: AiService,
    private passwords: PasswordManager,
    private translate: TranslateService,
    private dns: SecureDns,
    private requests: PageRequests,
    private ads: AdLists,
    private onQuitCancelled: () => void
  ) {
    startTabSleeper(() => [...this.windows]);
    app.on('before-quit', () => {
      this.saveNow(true);
      for (const w of this.windows) this.frozen.add(w.profile);
      this.quitting = true;
    });
  }

  get count(): number {
    return this.windows.size;
  }

  open(profile: ProfileContext, initial: { url?: string; saved?: SavedWindow } = {}): BrowserWindowController {
    this.frozen.delete(profile);
    this.profiles.touch(profile);
    this.applyShared(profile);
    const controller = new BrowserWindowController(
      profile,
      {
        uiSession: this.sessions.getUiSession(),
        profileSession: this.sessions.getProfileSession(profile.partition),
        permissions: this.permissions,
        passwords: this.passwords,
        profiles: this.profiles,
        icon: this.icon,
        update: this.update,
        media: this.media,
        safety: this.safety,
        ai: this.ai,
        translate: this.translate,
        dns: this.dns,
        requests: this.requests,
        ads: this.ads,
        openWindow: (p, url) => void this.open(p, url ? { url } : {}),
        openProfile: (id) => this.openProfile(this.profiles.get(id)),
        removeProfile: (id) => this.removeProfile(id),
        forgetOpenHistory: (p) => {
          for (const w of this.of(p)) for (const tab of w.tabs.all) tab.forgetHistory();
          this.saveNow();
        },
        onPreferencesChanged: (changed) => {
          this.profiles.applyPreferences(changed);
          this.applyShared(changed);
          this.windows.forEach((w) => w.push());
        },
        onSessionChanged: () => this.scheduleSave(),
        onLibraryChanged: (topic) => {
          this.libraryChanged(topic);
          if (topic === 'bookmarks') this.onBookmarksChanged(profile.id);
        },
        onSharedChanged: () => this.windows.forEach((w) => w.push()),
        onClosing: () => {
          if (!this.frozen.has(profile)) {
            if (this.of(profile).length > 1) return false;
            this.saveNow(true);
            this.frozen.add(profile);
          }
          return profile.prefs.get('general.startup') === 'restore';
        },
        onCloseCancelled: () => {
          this.quitting = false;
          this.frozen.clear();
          this.onQuitCancelled();
        }
      },
      initial
    );
    this.windows.add(controller);
    controller.window.on('focus', () => {
      this.profiles.touch(profile);
      this.applyShared(profile);
    });
    controller.window.once('closed', () => {
      this.windows.delete(controller);
      this.saveNow();
      if (profile.isPrivate && this.of(profile).length === 0) this.profiles.endPrivate(profile);
      if (this.windows.size === 0 && (this.quitting || process.platform !== 'darwin')) app.quit();
    });
    return controller;
  }

  /** Đưa hồ sơ ra trước; lần đầu trong phiên chạy thì mở lại các tab cũ của nó. `always`: bất kể cài đặt khởi động. */
  openProfile(profile: ProfileContext, always = false): void {
    const existing = this.of(profile).at(-1);
    if (existing) return this.show(existing);
    if (this.restored.has(profile)) return void this.open(profile);
    this.restored.add(profile);
    const saved = profile.data.loadSession(always).filter((w) => w.tabs.length > 0);
    const home = profile.prefs.get('general.startup') === 'home' ? profile.prefs.get('general.homepage') : '';
    if (saved.length === 0) this.open(profile, home ? { url: home } : {});
    else for (const window of saved) this.open(profile, { saved: window });
  }

  /** Đóng ngay mọi cửa sổ của hồ sơ rồi xóa nó. Nơi gọi phải đã hỏi người dùng. */
  async removeProfile(id: string): Promise<void> {
    const profile = this.profiles.get(id);
    const other = this.profiles.list().find((p) => p.id !== id);
    if (!other) throw new Error('Phải còn ít nhất một hồ sơ.');
    const closing = [...this.windows].filter((w) => w.profile.id === id);
    // Mở hồ sơ khác trước, để ứng dụng không thoát vì hết cửa sổ.
    if (closing.length === this.windows.size) this.openProfile(this.profiles.get(other.id));
    this.frozen.add(profile);
    for (const w of closing) w.window.destroy();
    await this.profiles.remove(id);
    this.windows.forEach((w) => w.push());
  }

  pushAll(): void {
    this.windows.forEach((w) => w.push());
  }

  /** Báo ở mọi cửa sổ mà hồ sơ của nó cho phép tự cập nhật. */
  announceUpdate(version: string, way: UpdateWay): void {
    const text = {
      self: `WebCRM ${version} đã tải xong, sẽ tự cài rồi mở lại khi bạn đóng ứng dụng.`,
      password: `WebCRM ${version} đã tải xong. Ubuntu cần mật khẩu của máy để cài.`,
      manual: `Có bản WebCRM mới: ${version}`
    }[way];
    for (const w of this.windows) if (w.profile.prefs.get('general.checkUpdates')) w.notify(text, { update: way === 'manual' ? 'view' : 'open' });
  }

  /** Các hồ sơ đang có cửa sổ, hồ sơ dùng gần nhất đứng cuối. */
  get openProfiles(): string[] {
    const ids = [...this.windows].filter((w) => !w.profile.isPrivate).map((w) => w.profile.id);
    const last = this.profiles.last().id;
    return [...new Set(ids)].sort((a, b) => Number(a === last) - Number(b === last));
  }

  get isDownloading(): boolean {
    return this.profiles.active.some((p) => p.downloads.list({ limit: 50 }).some((d) => d.state === 'progressing'));
  }

  get hasPrivate(): boolean {
    return [...this.windows].some((w) => w.profile.isPrivate);
  }

  get mayCheckUpdates(): boolean {
    return this.profiles.active.some((p) => p.prefs.get('general.checkUpdates'));
  }

  /** Gộp các thay đổi liền nhau (tiến độ tải, tiêu đề trang) thành một lần báo cho mọi cửa sổ. */
  libraryChanged(topic: LibraryTopic): void {
    if (this.pendingTopics.size === 0) {
      setTimeout(() => {
        for (const t of this.pendingTopics) this.windows.forEach((w) => w.sendLibraryChanged(t));
        this.pendingTopics.clear();
      }, LIBRARY_DELAY_MS);
    }
    this.pendingTopics.add(topic);
  }

  /** Tìm cửa sổ theo giao diện điều khiển của nó; dùng để xác thực IPC. */
  byUi(contents: WebContents): BrowserWindowController | undefined {
    return [...this.windows].find((w) => w.ui.webContents === contents);
  }

  byTab(contents: WebContents): BrowserWindowController | undefined {
    return [...this.windows].find((w) => w.sideTab?.contents === contents || w.tabs.all.some((t) => t.contents === contents));
  }

  of(profile: ProfileContext): BrowserWindowController[] {
    return [...this.windows].filter((w) => w.profile === profile);
  }

  focused(): BrowserWindowController | undefined {
    const window = BaseWindow.getFocusedWindow();
    return [...this.windows].find((w) => w.window === window) ?? [...this.windows].at(-1);
  }

  showLast(): void {
    const controller = this.focused();
    if (controller) this.show(controller);
    else this.open(this.profiles.last());
  }

  /** Địa chỉ do ứng dụng khác nhờ mở. Không bao giờ vào cửa sổ riêng tư. */
  openExternal(url: string): void {
    const focused = this.focused();
    const controller = focused && !focused.profile.isPrivate ? focused : [...this.windows].findLast((w) => !w.profile.isPrivate);
    if (!controller) return void this.open(this.profiles.last(), { url });
    this.show(controller);
    controller.tabs.create({ target: { url, upgraded: false } });
  }

  runShortcut(action: ShortcutAction): void {
    const controller = this.focused();
    if (controller) return controller.runShortcut(action);
    const profile = this.profiles.last();
    if (action.type === 'new-private-window') this.open(this.profiles.privateFor(profile));
    else if (action.type === 'new-tab' || action.type === 'new-window') this.open(profile);
  }

  /** Sáng/tối và DNS là cài đặt của cả ứng dụng trong Electron, nên theo hồ sơ của cửa sổ đang dùng. */
  private applyShared(profile: ProfileContext): void {
    const theme = profile.prefs.get('appearance.theme');
    if (nativeTheme.themeSource !== theme) nativeTheme.themeSource = theme;
    this.dns.setMode(profile.prefs.get('privacy.secureDns'));
  }

  private show(controller: BrowserWindowController): void {
    if (controller.window.isMinimized()) controller.window.restore();
    controller.window.focus();
  }

  private scheduleSave(): void {
    this.saveTimer ??= setTimeout(() => this.saveNow(), SAVE_DELAY_MS);
  }

  private saveNow(cleanExit = false): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const profiles = new Set([...this.windows].map((w) => w.profile));
    for (const profile of profiles) {
      if (!profile.isPrivate && !this.frozen.has(profile)) {
        profile.data.saveSession(this.of(profile).map((w) => w.saved()), cleanExit);
      }
    }
  }
}
