import { isVideoPage, VIDEO_PLAYER } from '../../shared/news';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BaseWindow, nativeTheme, screen, WebContentsView, type Session, type WebContents } from 'electron';
import { CHANNELS, type Command, type TabCommand, type UiEvent } from '../../shared/ipc';
import { LIBRARY_CHANNELS, type LibraryTopic, type PageLink } from '../../shared/library';
import { NO_PASSWORDS, type PasswordState } from '../../shared/passwords';
import { NO_EXTENSIONS, storeId, type Anchor, type ExtensionsState } from '../../shared/extensions';
import type { UpdateState } from '../../shared/update-api';
import { belongsTo, parseSites, siteOf, type SafetyCategory } from '../../shared/safety';
import { DEFAULT_PREFERENCES, PREFERENCE_KEYS, type PreferenceKey } from '../../shared/settings';
import type { RequestAnswer } from '../../shared/tools';
import type { PanelBounds } from '../../shared/ai-sites';
import type { ContentInsets, Notice, WindowState } from '../../shared/types';
import type { AiService } from './ai/service';
import type { AdLists } from './adblock/ad-lists';
import { applyIcon } from './bookmark-icons';
import type { ProfileContext, SavedWindow } from './data-port';
import { SETTINGS_URL } from './internal-pages';
import type { MediaService } from './media/media-service';
import { popupMainMenu, popupPageMenu, popupTabMenu, popupUiMenu } from './menu';
import { choosePdfs, printPage, savePdf } from './page-tools';
import { isWebUrl, resolveTarget } from './navigation-manager';
import { webOrigin, type PermissionManager } from './permission-manager';
import type { PasswordManager } from './passwords/password-manager';
import type { SecureDns } from './secure-dns';
import type { SafetyGuard } from './safety/safety-guard';
import type { ProfileManager } from './profile-manager';
import { UI_URL } from './protocol';
import { matchShortcut, type ShortcutAction } from './shortcuts';
import { languageName, NO_TRANSLATION } from '../../shared/translate';
import { TabManager } from './tab-manager';
import { translatable, type TranslateService } from './translate/translate-service';
import type { PageRequests } from './tools/page-requests';
import { togglePictureInPicture } from './tools/picture-in-picture';
import { readerImage } from './tools/reader';
import { takeScreenshot } from './tools/screenshot';
import type { OpenDisposition, Tab, TabHost } from './tab';

const DEFAULT_INSETS: ContentInsets = { top: 88, left: 0, right: 0, bottom: 0 };
const MAX_NOTICES = 3;
/** Khe giữa hai nửa màn hình và vạch báo nửa đang dùng; phải khớp với src/components/browser/SplitView.tsx. */
const SPLIT_GAP = 4;
const SPLIT_TOP = 3;

export interface WindowServices {
  uiSession: Session;
  profileSession: Session;
  icon: string;
  update(): UpdateState;
  media: MediaService;
  safety: SafetyGuard;
  ai: AiService;
  translate: TranslateService;
  dns: SecureDns;
  ads: AdLists;
  permissions: PermissionManager;
  passwords: PasswordManager;
  requests: PageRequests;
  profiles: ProfileManager;
  openProfile(id: string): void;
  removeProfile(id: string): Promise<void>;
  forgetOpenHistory(profile: ProfileContext): void;
  onPreferencesChanged(profile: ProfileContext): void;
  openWindow(profile: ProfileContext, url?: string): void;
  /** Phiên của mọi cửa sổ cần được lưu lại. */
  onSessionChanged(): void;
  /** Trạng thái dùng chung giữa các cửa sổ đã đổi (ví dụ danh sách tab đã đóng). */
  onSharedChanged(): void;
  onLibraryChanged(topic: LibraryTopic): void;
  /** Cửa sổ bắt đầu đóng, trước khi tab nào bị hủy. Trả về true nếu các tab sẽ tự mở lại lần sau. */
  onClosing(): boolean;
  onCloseCancelled(): void;
}

/** Bỏ vị trí đã lưu nếu màn hình đó không còn được nối. */
function visibleBounds(bounds: SavedWindow['bounds'] | undefined): Partial<Electron.Rectangle> {
  if (!bounds) return {};
  const { workArea } = screen.getDisplayMatching(bounds);
  const onScreen =
    bounds.x < workArea.x + workArea.width - 80 && bounds.x + bounds.width > workArea.x + 80 &&
    bounds.y >= workArea.y - 10 && bounds.y < workArea.y + workArea.height - 40;
  return onScreen ? bounds : { width: bounds.width, height: bounds.height };
}

/**
 * Một cửa sổ WebCRM = một view giao diện điều khiển + nhiều view trang web.
 * View giao diện phủ cả cửa sổ và nằm DƯỚI trang web; khi cần vẽ đè lên trang
 * (gợi ý địa chỉ, hộp thoại) nó được đưa lên trên với nền trong suốt.
 */
export class BrowserWindowController implements TabHost {
  readonly window: BaseWindow;
  readonly tabs: TabManager;
  readonly ui: WebContentsView;

  private insets = DEFAULT_INSETS;
  private overlay = false;
  /** Trang AI nằm trong bảng trợ lý. Không phải một tab: không có trên thanh tab, không được lưu cùng phiên. */
  private side: { tab: Tab; bounds: PanelBounds | null } | null = null;
  private htmlFullscreenTab: Tab | null = null;
  /** F11: trang web phủ cả màn hình; khung hiện lại khi cần gõ hoặc trả lời. */
  private chromeHidden = false;
  private notices: Notice[] = [];
  private pushScheduled = false;
  /** Sự kiện xảy ra trước khi giao diện sẵn sàng nghe; null khi đã sẵn sàng. */
  private waitingEvents: UiEvent[] | null = [];
  /** Mã của hai tab đi cùng nhau; chỉ hiện cạnh nhau khi một trong hai đang mở. */
  private pair: { left: string; right: string } | null = null;
  private closingAll = false;
  closingWithSession = false;

  constructor(readonly profile: ProfileContext, private services: WindowServices, initial: { url?: string; saved?: SavedWindow } = {}) {
    this.window = new BaseWindow({
      width: 1280,
      height: 820,
      ...visibleBounds(initial.saved?.bounds),
      minWidth: 560,
      minHeight: 400,
      title: 'WebCRM',
      icon: services.icon,
      backgroundColor: profile.isPrivate || nativeTheme.shouldUseDarkColors ? '#0f172a' : '#e8eef8',
      // macOS giữ ba nút đèn giao thông; Windows/Linux dùng nút do giao diện vẽ.
      ...(process.platform === 'darwin'
        ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 14, y: 14 } }
        : { frame: false })
    });

    this.ui = new WebContentsView({
      webPreferences: {
        session: services.uiSession,
        preload: join(__dirname, '../preload/index.js'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        spellcheck: false
      }
    });
    this.ui.setBackgroundColor('#00000000');
    this.window.contentView.addChildView(this.ui);
    // Nút "Xem trên YouTube" trong trình phát mở thành tab; ngoài ra giao diện không mở được cửa sổ nào.
    this.ui.webContents.setWindowOpenHandler(({ url }) => {
      if (isVideoPage(url)) this.tabs.create({ target: { url, upgraded: false } });
      return { action: 'deny' };
    });
    this.ui.webContents.on('will-frame-navigate', (event) => {
      if (event.isMainFrame || !event.url.startsWith(VIDEO_PLAYER)) event.preventDefault();
    });
    this.ui.webContents.on('render-process-gone', () => {
      this.waitingEvents = [];
      if (!this.window.isDestroyed()) this.ui.webContents.reload();
    });
    this.bindShortcuts(this.ui.webContents);
    this.ui.webContents.on('context-menu', (_e, params) => void popupUiMenu(this, params, this.areaAt(params.x, params.y)));
    void this.ui.webContents.loadURL(profile.isPrivate ? `${UI_URL}?private` : UI_URL);

    this.tabs = new TabManager(this, {
      onAttach: (tab) => {
        this.window.contentView.addChildView(tab.view);
        this.profile.extensions?.addTab(tab.contents, this.window);
        if (this.overlay) this.window.contentView.addChildView(this.ui);
        // Electron 32 không có focusOnNavigation: trang vừa tải tự giành con trỏ, kể cả trang trống giữ chỗ và tab nền.
        // Phải đợi hết lượt: chuyển con trỏ ngay trong sự kiện focus sẽ bị chính lần focus đó ghi đè.
        tab.contents.on('focus', () => setImmediate(() => {
          if (this.window.isDestroyed() || tab.destroyed || !tab.contents.isFocused()) return;
          if (tab !== this.tabs.activeTab || tab.page) this.focusPage();
        }));
      },
      onDetach: (tab) => {
        // Tab ngủ được thay bằng bản khác có cùng mã nên cặp vẫn còn.
        if (this.pair && (this.pair.left === tab.id || this.pair.right === tab.id) && !this.tabs.get(tab.id)) this.pair = null;
        if (!this.window.isDestroyed()) this.window.contentView.removeChildView(tab.view);
      },
      onActivated: () => {
        this.services.passwords.closePicker();
        if (this.htmlFullscreenTab && this.htmlFullscreenTab !== this.tabs.activeTab) this.setHtmlFullscreen(null);
        this.partner?.wake();
        this.layout();
        this.focusActive();
        if (this.tabs.activeTab) this.profile.extensions?.selectTab(this.tabs.activeTab.contents);
      },
      onEmpty: () => this.window.destroy(),
      onChange: () => {
        this.push();
        this.services.onSessionChanged();
      }
    });

    this.window.on('resize', () => this.layout());
    for (const event of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'] as const) {
      this.window.on(event as 'maximize', () => {
        if (event === 'leave-full-screen') this.chromeHidden = false;
        this.layout();
        this.push();
      });
    }
    this.window.on('close', (event) => {
      if (this.tabs.all.length === 0) return;
      event.preventDefault();
      if (this.closingAll) return;
      this.closingAll = true;
      this.closingWithSession = this.services.onClosing();
      for (const tab of [...this.tabs.all]) this.tabs.close(tab);
    });
    // BaseWindow không tự hủy webContents của các view con.
    this.window.once('closed', () => {
      for (const tab of [...this.tabs.all]) tab.destroy();
      if (!this.ui.webContents?.isDestroyed()) this.ui.webContents.close();
    });

    if (initial.saved?.maximized) this.window.maximize();
    this.layout();
    this.open(initial);
  }

  get session(): Session {
    return this.services.profileSession;
  }

  private open({ url, saved }: { url?: string; saved?: SavedWindow }): void {
    if (saved?.tabs.length) {
      const tabs = this.tabs.restoreGroups(saved.groups ?? [], () => saved.tabs.map((t) =>
        this.tabs.create({ history: t, asleepTitle: t.title, pinned: t.pinned, group: t.group ?? null, activate: false })
      ));
      this.tabs.activate(tabs[saved.activeIndex] ?? tabs[0]!);
    } else {
      this.tabs.create(url ? { target: { url, upgraded: false } } : {});
    }
  }

  saved(): SavedWindow {
    return { ...this.tabs.saved(), bounds: this.window.getNormalBounds(), maximized: this.window.isMaximized() };
  }

  // ---- Bố cục -------------------------------------------------------------

  private layout(): void {
    if (this.window.isDestroyed()) return;
    const { width, height } = this.window.getContentBounds();
    this.ui.setBounds({ x: 0, y: 0, width, height });
    const { top, left, right, bottom } = this.htmlFullscreenTab || this.chromeHidden ? { top: 0, left: 0, right: 0, bottom: 0 } : this.insets;
    const bounds = { x: left, y: top, width: Math.max(0, width - left - right), height: Math.max(0, height - top - bottom) };
    const split = this.tabs && !this.htmlFullscreenTab && this.isSplit;
    const side = Math.floor((bounds.width - SPLIT_GAP) / 2);
    const half = (tab: Tab): Electron.Rectangle => ({
      x: tab.id === this.pair?.left ? left : left + bounds.width - side, y: top + SPLIT_TOP, width: Math.max(0, side), height: Math.max(0, bounds.height - SPLIT_TOP)
    });
    for (const tab of this.tabs?.all ?? []) {
      if (tab.destroyed) continue;
      const visible = this.isShown(tab) && !tab.showsError && !tab.page && !tab.reader;
      // Tab ẩn cũng nhận kích thước mới để không bị giật khi chuyển sang.
      tab.view.setBounds(split && this.isShown(tab) ? half(tab) : bounds);
      tab.view.setVisible(visible);
    }
    if (!this.side || this.side.tab.destroyed) return;
    const { tab, bounds: place } = this.side;
    if (place) tab.view.setBounds(place);
    tab.view.setVisible(place !== null && !this.htmlFullscreenTab && !this.chromeHidden && !tab.showsError);
  }

  get sideTab(): Tab | null {
    return this.side && !this.side.tab.destroyed ? this.side.tab : null;
  }

  /** Không có `bounds`: giấu đi nhưng giữ nguyên trang. */
  setSideTab(tab: Tab | null, bounds: PanelBounds | null): void {
    if (this.window.isDestroyed()) return;
    const old = this.sideTab;
    if (old && old !== tab) this.window.contentView.removeChildView(old.view);
    this.side = tab && { tab, bounds };
    if (tab && old !== tab) {
      this.window.contentView.addChildView(tab.view);
      if (this.overlay) this.window.contentView.addChildView(this.ui);
    }
    this.layout();
  }

  /** Lời hỏi của tab đang mở được trả lời trước, rồi tới trang AI trong bảng. */
  private prompted<T>(find: (contents: WebContents) => T | null): T | null {
    for (const tab of [this.tabs.activeTab, this.sideTab]) {
      const found = tab && !tab.destroyed ? find(tab.contents) : null;
      if (found) return found;
    }
    return null;
  }

  // ---- Chia đôi màn hình ---------------------------------------------------

  /** Tab ở nửa bên kia, khi màn hình đang chia đôi. */
  private get partner(): Tab | undefined {
    const active = this.tabs.activeTab;
    if (!this.pair || !active) return undefined;
    if (active.id === this.pair.left) return this.tabs.get(this.pair.right);
    return active.id === this.pair.right ? this.tabs.get(this.pair.left) : undefined;
  }

  get isSplit(): boolean {
    return this.partner !== undefined;
  }

  isShown(tab: Tab): boolean {
    return tab === this.tabs.activeTab || tab === this.partner;
  }

  /** Đặt tab này cạnh tab đang mở. Không có `tab`: thôi chia đôi, hoặc mở một tab mới ở nửa bên phải. */
  split(tab?: Tab): void {
    const active = this.tabs.activeTab;
    if (!active) return;
    if (!tab && this.partner) {
      this.pair = null;
      this.tabs.activate(active);
      return;
    }
    const other = tab ?? this.tabs.create({ activate: false, group: active.group, position: this.tabs.all.indexOf(active) + 1 });
    if (other === active) return;
    this.pair = { left: active.id, right: other.id };
    this.tabs.activate(tab ? active : other);
  }

  /** Phần của giao diện nằm ở điểm này: khung phía trên, trang tab mới, hoặc chỗ khác. */
  private areaAt(x: number, y: number): 'top' | 'newtab' | 'other' {
    const { top, left, right, bottom } = this.insets;
    if (y < top) return 'top';
    const { width, height } = this.ui.getBounds();
    const inPage = x >= left && x < width - right && y < height - bottom;
    return inPage && !this.overlay && this.tabs.activeTab?.page === 'newtab' ? 'newtab' : 'other';
  }

  setInsets(insets: ContentInsets): void {
    this.insets = insets;
    this.layout();
  }

  setOverlay(open: boolean): void {
    if (this.overlay === open) return;
    this.overlay = open;
    // addChildView với view đã có sẵn chỉ đổi thứ tự: cuối danh sách là trên cùng, 0 là dưới cùng.
    if (open) this.window.contentView.addChildView(this.ui);
    else this.window.contentView.addChildView(this.ui, 0);
  }

  focusActive(): void {
    const tab = this.tabs.activeTab;
    if (!tab || tab.destroyed || this.overlay) return;
    if (tab.page === 'newtab' || tab.showsError) this.sendUiEvent('focus-address');
    else if (tab.page || tab.reader) this.ui.webContents.focus();
    else tab.contents.focus();
  }

  // ---- Đồng bộ trạng thái -------------------------------------------------

  state(): WindowState {
    return {
      tabs: this.tabs.states(),
      activeTabId: this.tabs.activeTab?.id ?? null,
      groups: [...this.tabs.groups],
      split: this.isSplit ? this.pair : null,
      request: this.prompted((contents) => this.services.requests.for(contents)),
      canRestoreTab: this.profile.data.closedTabCount() > 0,
      maximized: this.window.isMaximized(),
      fullscreen: this.window.isFullScreen(),
      isPrivate: this.profile.isPrivate,
      profile: { id: this.profile.id, name: this.profile.name, avatar: this.profile.avatar },
      permissionPrompt: this.prompted((contents) => this.services.permissions.promptFor(contents)),
      passwords: this.passwordState(),
      notices: this.notices,
      bookmarkId: this.currentBookmarkId(),
      prefs: this.profile.prefs.all(),
      update: this.services.update(),
      downloading: this.downloading(),
      media: { found: this.websiteTab !== null && this.services.media.detector.found(this.websiteTab.contents), tools: this.services.media.tools.state },
      translation: this.websiteTab ? this.services.translate.state(this.websiteTab.contents) : NO_TRANSLATION,
      extensions: this.extensionsState()
    };
  }

  private passwordState(): PasswordState {
    const tab = this.websiteTab;
    if (!tab) return NO_PASSWORDS;
    const state = this.services.passwords.state(tab.contents);
    const { picker } = state;
    return picker ? { ...state, picker: { ...picker, x: picker.x + this.insets.left, y: picker.y + this.insets.top } } : state;
  }

  private extensionsState(): ExtensionsState {
    const { extensions } = this.profile;
    if (!extensions) return NO_EXTENSIONS;
    const tab = this.tabs.activeTab;
    const offer = tab && !tab.destroyed ? storeId(tab.currentUrl) : null;
    return { items: extensions.toolbar(tab && !tab.destroyed ? tab.contents.id : null), offer: offer && !extensions.has(offer) ? offer : null };
  }

  /** Gộp nhiều thay đổi trong cùng một lượt thành một lần gửi. */
  push(): void {
    if (this.pushScheduled) return;
    this.pushScheduled = true;
    setImmediate(() => {
      this.pushScheduled = false;
      if (this.window.isDestroyed() || !this.ui.webContents || this.ui.webContents.isDestroyed()) return;
      this.ui.webContents.send(CHANNELS.stateChanged, this.state());
    });
  }

  sendUiEvent(event: UiEvent): void {
    if (!this.ui.webContents || this.ui.webContents.isDestroyed()) return;
    this.showChrome();
    // Mọi sự kiện này đều dẫn tới chỗ gõ hoặc bấm trong giao diện.
    this.ui.webContents.focus();
    if (this.waitingEvents) this.waitingEvents.push(event);
    else this.ui.webContents.send(CHANNELS.uiEvent, event);
  }

  sendToUi(channel: string, payload: unknown): void {
    if (this.window.isDestroyed() || !this.ui.webContents || this.ui.webContents.isDestroyed()) return;
    this.ui.webContents.send(channel, payload);
  }

  /** Mở trợ lý AI với đoạn đang được bôi đen. Chưa gửi gì cho tới khi người dùng hỏi. */
  askAiAbout(text: string): void {
    this.services.ai.chatOf(this).quote(text);
    this.sendUiEvent('show-ai');
  }

  // ---- Dấu trang, lịch sử, tải xuống ---------------------------------------

  private currentBookmarkId(): number | null {
    const tab = this.tabs.activeTab;
    if (!tab || tab.destroyed || !isWebUrl(tab.currentUrl)) return null;
    return this.profile.store.bookmarks.findByUrl(tab.currentUrl)[0]?.id ?? null;
  }

  private downloading(): WindowState['downloading'] {
    const active = this.profile.downloads.list({ limit: 50 }).filter((d) => d.state === 'progressing');
    const total = active.reduce((sum, d) => sum + d.totalBytes, 0);
    const known = active.length > 0 && active.every((d) => d.totalBytes > 0);
    return { count: active.length, progress: known ? active.reduce((sum, d) => sum + d.receivedBytes, 0) / total : null };
  }

  /** Lưu trang đang mở, hoặc trả về dấu trang đã có của nó. */
  bookmarkCurrent(): number | null {
    const existing = this.currentBookmarkId();
    const tab = this.tabs.activeTab;
    if (existing !== null || !tab || !isWebUrl(tab.currentUrl)) return existing;
    const { id } = this.profile.store.bookmarks.add({ url: tab.currentUrl, title: tab.state().title, faviconUrl: tab.icon });
    this.libraryChanged('bookmarks');
    return id;
  }

  /** Trang được kéo vào thanh dấu trang. `index` tính trên danh sách đang hiện, kể cả mục sắp chuyển. */
  bookmarkPage({ url, title }: PageLink, folderId: number, index?: number): void {
    if (!isWebUrl(url)) return;
    const { bookmarks, siteIcons } = this.profile.store;
    const existing = bookmarks.findByUrl(url)[0];
    if (existing) {
      const from = bookmarks.children(folderId).findIndex((n) => n.type === 'bookmark' && n.id === existing.id);
      bookmarks.move(existing, folderId, index !== undefined && from >= 0 && from < index ? index - 1 : index);
    } else {
      const icon = this.tabs.all.find((t) => t.currentUrl === url)?.icon ?? siteIcons.get(new URL(url).host);
      bookmarks.add({ url, title, folderId, faviconUrl: icon, ...(index === undefined ? {} : { index }) });
    }
    this.libraryChanged('bookmarks');
  }

  libraryChanged(topic: LibraryTopic): void {
    this.services.onLibraryChanged(topic);
  }

  sendLibraryChanged(topic: LibraryTopic): void {
    if (this.window.isDestroyed() || !this.ui.webContents || this.ui.webContents.isDestroyed()) return;
    this.ui.webContents.send(LIBRARY_CHANNELS.changed, topic);
    if (topic !== 'history') this.push();
  }

  // ---- Hồ sơ, quyền, riêng tư ----------------------------------------------

  get profiles(): ProfileManager {
    return this.services.profiles;
  }

  openPrivate(url?: string): void {
    this.services.openWindow(this.profiles.privateFor(this.profile), url);
  }

  openProfile(id: string): void {
    this.services.openProfile(id);
  }

  removeProfile(id: string): Promise<void> {
    return this.services.removeProfile(id);
  }

  /** Xóa lịch sử thì nút Back của các tab đang mở cũng không được nhớ nữa. */
  forgetOpenHistory(): void {
    this.services.forgetOpenHistory(this.profile);
  }

  sharedChanged(): void {
    this.services.onSharedChanged();
  }

  currentOrigin(): string | null {
    const tab = this.tabs.activeTab;
    return tab && !tab.destroyed && !tab.showsError ? webOrigin(tab.currentUrl) : null;
  }

  answerPermission(id: string, answer: 'allow' | 'deny' | 'dismiss'): void {
    for (const tab of [this.tabs.activeTab, this.sideTab]) if (tab) this.services.permissions.answer(tab.contents, id, answer);
    this.focusPage();
  }

  answerRequest(id: string, answer: RequestAnswer): void {
    for (const tab of [this.tabs.activeTab, this.sideTab]) if (tab) this.services.requests.answer(tab.contents, id, answer);
  }

  onPageLeft(contents: WebContents): void {
    this.services.permissions.cancel(contents);
    this.services.requests.cancel(contents);
  }

  onVisited(): void {
    this.libraryChanged('history');
  }

  onFavicon(url: string, icon: string): void {
    // Cửa sổ riêng tư không được để lại dấu vết trong dấu trang chung.
    if (this.profile.isPrivate) return;
    if (URL.canParse(url)) this.profile.store.siteIcons.set(new URL(url).hostname, icon);
    if (applyIcon(this.profile, url, icon)) this.libraryChanged('bookmarks');
  }

  closeIfBlank(contents: WebContents): void {
    const tab = this.tabs.all.find((t) => t.contents === contents);
    if (tab?.isBlank && this.tabs.all.length > 1) setImmediate(() => tab.destroy());
  }

  // ---- Lệnh ---------------------------------------------------------------

  navigate(input: string, newTab = false): void {
    const target = resolveTarget(input, this.profile.data);
    if (!target) return;
    const tab = this.tabs.activeTab;
    if (newTab || !tab) {
      this.tabs.create({ target });
    } else {
      tab.load(target);
      this.focusPage();
    }
  }

  command(name: Command): void {
    const tab = this.tabs.activeTab;
    switch (name) {
      // Tab đầu tiên được chọn trước khi giao diện kịp tải, nên phải đặt con trỏ lại.
      case 'ui-ready': {
        const waiting = this.waitingEvents ?? [];
        this.waitingEvents = null;
        this.focusActive();
        for (const event of waiting) if (event !== 'focus-address') this.sendUiEvent(event);
        break;
      }
      case 'new-tab': this.tabs.create(); break;
      case 'new-window': this.services.openWindow(this.profiles.normal(this.profile)); break;
      case 'new-private-window': this.openPrivate(); break;
      case 'restore-tab':
        this.tabs.restoreClosed();
        this.services.onSharedChanged();
        break;
      case 'back': tab?.back(); break;
      case 'forward': tab?.forward(); break;
      case 'reload': tab?.reload(); break;
      case 'stop': tab?.stop(); break;
      case 'home': this.goHome(); break;
      case 'minimize': this.window.minimize(); break;
      case 'toggle-maximize':
        if (this.window.isMaximized()) this.window.unmaximize();
        else this.window.maximize();
        break;
      case 'close-window': this.window.close(); break;
      case 'show-main-menu': popupMainMenu(this); break;
      case 'toggle-bookmarks-bar': {
        this.setPreference('bookmarks.showBar', !this.profile.prefs.get('bookmarks.showBar'));
        break;
      }
      case 'focus-page': this.focusPage(); break;
      case 'open-settings': this.openSettings(); break;
      case 'zoom-in': tab?.setZoom('in'); break;
      case 'zoom-out': tab?.setZoom('out'); break;
      case 'zoom-reset': tab?.setZoom('reset'); break;
      case 'print': void this.print(); break;
      case 'save-pdf': void this.savePdf(); break;
      case 'open-pdf': void choosePdfs(this.window).then((paths) => paths.forEach((p) => this.openPdf(p))); break;
      case 'view-source': this.viewSource(); break;
      case 'toggle-dev-tools': this.toggleDevTools(); break;
      case 'toggle-fullscreen': this.toggleFullscreen(); break;
      case 'toggle-reader': if (this.websiteTab) void this.websiteTab.toggleReader(); break;
      case 'toggle-split': this.split(); break;
      case 'toggle-pip': void this.togglePip(); break;
      case 'screenshot-visible': void this.screenshot('visible'); break;
      case 'screenshot-whole': void this.screenshot('whole'); break;
      case 'screenshot-copy': void this.screenshot('copy'); break;
      case 'leave-blocked': tab?.leaveBlocked(); this.focusActive(); break;
      case 'open-anyway':
        // Chỉ trang nguy hiểm mới mở được ngay từ trang cảnh báo; hai loại kia phải vào Cài đặt.
        if (!tab?.isBlocked || this.blockReason(tab.currentUrl) !== 'danger') break;
        this.services.safety.accept(tab.currentUrl, this.profile);
        tab.reload();
        this.focusPage();
        break;
    }
  }

  // ---- Tiện ích mở rộng ----------------------------------------------------

  activateExtension(id: string, anchor: Anchor): void {
    const tab = this.tabs.activeTab;
    if (tab && !tab.destroyed) this.profile.extensions?.activate(id, tab.contents, anchor);
  }

  openExtensionOptions(id: string): void {
    const url = this.profiles.normal(this.profile).extensions?.optionsUrl(id);
    if (!url) return;
    // Trang của tiện ích chỉ mở được ở hồ sơ thường.
    if (this.profile.isPrivate) this.services.openWindow(this.profiles.normal(this.profile), url);
    else this.tabs.create({ target: { url, upgraded: false } });
  }

  // ---- Cài đặt và công cụ trang --------------------------------------------

  setPreference(key: PreferenceKey, value: unknown): void {
    this.profile.prefs.set(key, value);
    this.services.onPreferencesChanged(this.profile);
  }

  resetPreferences(): void {
    for (const key of PREFERENCE_KEYS) this.profile.prefs.set(key, DEFAULT_PREFERENCES[key]);
    this.services.onPreferencesChanged(this.profile);
  }

  async readerImage(block: number): Promise<string | null> {
    const url = this.tabs.activeTab?.reader?.images.get(block);
    return url && !this.blockReason(url) ? readerImage(this.session, url) : null;
  }

  private async togglePip(): Promise<void> {
    const tab = this.websiteTab;
    if (tab && !(await togglePictureInPicture(tab.contents))) this.notify('Không thấy video nào đưa ra cửa sổ nổi được. Hãy bấm phát video trước.');
  }

  private async screenshot(mode: 'visible' | 'whole' | 'copy'): Promise<void> {
    const tab = this.websiteTab;
    if (!tab || tab.reader) return;
    try {
      const message = await takeScreenshot(this.window, tab.contents, mode);
      if (message) this.notify(message);
    } catch (error) {
      console.error('[webcrm] Không chụp được trang:', error);
      this.notify('Không chụp được trang này.');
    }
  }

  /** Mỗi cửa sổ chỉ cần một tab cài đặt. */
  private openSettings(): void {
    const existing = this.tabs.all.find((t) => t.currentUrl === SETTINGS_URL);
    if (existing) this.tabs.activate(existing);
    else this.tabs.create({ target: { url: SETTINGS_URL, upgraded: false } });
  }

  private goHome(): void {
    const target = resolveTarget(this.profile.prefs.get('general.homepage'), this.profile.data);
    if (target) this.tabs.activeTab?.load(target);
    else this.tabs.activeTab?.loadNewTab();
  }

  private focusPage(): void {
    const tab = this.tabs.activeTab;
    if (!tab || tab.destroyed) return;
    if (tab.page || tab.showsError || tab.reader) this.ui.webContents.focus();
    else tab.contents.focus();
  }

  /** Tab đang hiện một website; trang nội bộ và trang lỗi không có gì để in, lưu hay xem nguồn. */
  private get websiteTab(): Tab | null {
    const tab = this.tabs.activeTab;
    return tab && !tab.destroyed && !tab.page && !tab.showsError ? tab : null;
  }

  get websiteContents(): WebContents | null {
    return this.websiteTab?.contents ?? null;
  }

  /** Dịch trang đang mở, hoặc trở về bản gốc nếu đã dịch. */
  toggleTranslation(): void {
    const tab = this.websiteTab;
    if (!tab) return;
    const { translate } = this.services;
    const { status, source } = translate.state(tab.contents);
    if (status === 'done' || status === 'working' || status === 'downloading') void translate.restore(tab.contents);
    else if (source) void translate.start(tab.contents, source);
    else void translate.open(tab.contents);
  }

  /** Tên mục trong menu, hoặc null khi trang không dịch được. */
  get translationLabel(): string | null {
    const tab = this.websiteTab;
    if (!tab || !translatable(tab.contents)) return null;
    const { status } = this.services.translate.state(tab.contents);
    return status === 'done' || status === 'working' || status === 'downloading' ? 'Xem bản gốc của trang' : `Dịch trang này sang ${languageName(this.profile.prefs.get('translate.target'))}`;
  }

  get hasWebsite(): boolean {
    return this.websiteTab !== null;
  }

  find(text: string, forward: boolean, fresh: boolean): void {
    this.tabs.activeTab?.find(text, forward, fresh);
  }

  stopFind(): void {
    for (const tab of this.tabs.all) tab.stopFind();
  }

  private async print(): Promise<void> {
    const tab = this.websiteTab;
    const error = tab && (await printPage(tab.contents));
    if (error) this.notify('Không in được trang này. Hãy kiểm tra máy in.');
  }

  /** Mở file PDF trên máy trong một tab mới. */
  openPdf(path: string): void {
    if (!this.window.isDestroyed()) this.tabs.create({ target: { url: pathToFileURL(path).href, upgraded: false } });
  }

  private async savePdf(): Promise<void> {
    const tab = this.websiteTab;
    if (!tab) return;
    // PDF trên web: tải đúng file gốc thay vì tạo lại từ hình ảnh đang hiện.
    if (tab.isPdf && isWebUrl(tab.currentUrl)) return tab.contents.downloadURL(tab.currentUrl);
    try {
      const path = await savePdf(this.window, tab.contents);
      if (path) this.notify(`Đã lưu PDF vào ${path}`);
    } catch (error) {
      console.error('[webcrm] Không lưu được PDF:', error);
      this.notify('Không lưu được PDF. File có thể đang mở ở ứng dụng khác.');
    }
  }

  private viewSource(): void {
    const tab = this.websiteTab;
    if (!tab || !isWebUrl(tab.currentUrl)) return;
    this.tabs.create({ target: { url: `view-source:${tab.currentUrl}`, upgraded: false }, position: this.tabs.all.indexOf(tab) + 1 });
  }

  private toggleDevTools(): void {
    const tab = this.websiteTab;
    if (!tab || !this.profile.prefs.get('tools.devTools')) return;
    if (tab.contents.isDevToolsOpened()) tab.contents.closeDevTools();
    else tab.contents.openDevTools({ mode: 'detach' });
  }

  private toggleFullscreen(): void {
    const on = !this.window.isFullScreen();
    this.chromeHidden = on;
    this.window.setFullScreen(on);
    this.layout();
  }

  private showChrome(): void {
    if (!this.chromeHidden) return;
    this.chromeHidden = false;
    this.layout();
  }

  onPromptsChanged(): void {
    this.showChrome();
    this.push();
  }

  tabCommand(name: TabCommand, tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    switch (name) {
      case 'activate': this.tabs.activate(tab); break;
      case 'close': this.tabs.close(tab); break;
      case 'toggle-mute': tab.toggleMute(); break;
      case 'show-menu': popupTabMenu(this, tab); break;
    }
  }

  runShortcut(action: ShortcutAction): void {
    const tab = this.tabs.activeTab;
    switch (action.type) {
      case 'close-tab': if (tab) this.tabs.close(tab); break;
      case 'focus-address': this.sendUiEvent('focus-address'); break;
      case 'edit-bookmark':
      case 'open-clear-data':
      case 'search-tabs':
      case 'open-find':
      case 'find-next':
      case 'find-previous':
      case 'panel-bookmarks':
      case 'panel-history':
      case 'panel-ai':
      case 'panel-downloads': this.sendUiEvent(action.type); break;
      case 'hard-reload': tab?.reload(true); break;
      case 'next-tab': this.tabs.activateOffset(1); break;
      case 'previous-tab': this.tabs.activateOffset(-1); break;
      case 'tab-number': this.tabs.activateNumber(action.number); break;
      default: this.command(action.type);
    }
  }

  bindShortcuts(contents: WebContents): void {
    contents.on('before-input-event', (event, input) => {
      if (this.chromeHidden && input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        return this.toggleFullscreen();
      }
      const action = matchShortcut(input, process.platform);
      if (!action) return;
      event.preventDefault();
      this.runShortcut(action);
    });
  }

  // ---- TabHost ------------------------------------------------------------

  rescueDns(url: string, code: number): Promise<boolean> | null {
    const attempt = this.services.dns.rescue(url, code);
    return attempt && attempt.then(async (now) => {
      if (!now) return false;
      await this.session.clearHostResolverCache();
      if (now === 'secure') this.notify('Mạng đang chặn trang này. WebCRM mở lại bằng DNS bảo mật.');
      return true;
    });
  }

  blockReason(url: string): SafetyCategory | null {
    return this.services.safety.check(url, this.profile);
  }

  isAdPopup(url: string, opener: string): boolean {
    const { prefs } = this.profile;
    const page = siteOf(opener);
    if (!prefs.get('ads.block') || parseSites(prefs.get('ads.allowed')).some((s) => belongsTo(page, s))) return false;
    return this.services.ads.blocksPopup(url, page);
  }

  attachPageHandlers(tab: Tab): void {
    this.bindShortcuts(tab.contents);
    this.services.passwords.watch(tab.contents, this.profile, () => {
      const { x, y } = this.window.getContentBounds();
      return { x: x + this.insets.left, y: y + this.insets.top };
    });
    this.services.media.detector.watch(tab.contents, () => this.push());
    this.services.translate.watch(tab.contents, () => this.profile.prefs.all(), () => this.push());
    // Bấm vào nửa màn hình bên kia là chuyển sang tab đó.
    tab.contents.on('input-event', (_e, input) => {
      if (input.type === 'mouseDown' && tab === this.partner) this.tabs.activate(tab);
    });
    tab.contents.on('context-menu', (_e, params) => void popupPageMenu(this, tab, params));
  }

  onTabChanged(tab: Tab): void {
    if (this.isShown(tab)) this.layout();
    this.push();
    this.services.onSessionChanged();
  }

  onTabDestroyed(tab: Tab): void {
    this.tabs.remove(tab);
    if (this.htmlFullscreenTab === tab) this.setHtmlFullscreen(null);
  }

  onTabCloseCancelled(): void {
    if (this.closingAll) this.services.onCloseCancelled();
    this.closingAll = false;
    this.closingWithSession = false;
  }

  onHtmlFullscreen(tab: Tab, on: boolean): void {
    if (on && tab !== this.tabs.activeTab) return;
    this.setHtmlFullscreen(on ? tab : null);
  }

  private setHtmlFullscreen(tab: Tab | null): void {
    if (this.window.isDestroyed()) return;
    this.htmlFullscreenTab = tab;
    this.window.setFullScreen(tab !== null);
    this.layout();
  }

  openUrl(url: string, disposition: OpenDisposition, opener: Tab): void {
    if (disposition === 'window') return this.services.openWindow(this.profile, url);
    this.tabs.create({
      target: { url, upgraded: false },
      activate: disposition === 'foreground',
      group: opener.group,
      position: this.tabs.all.indexOf(opener) + 1
    });
  }

  openInWindow(url: string): void {
    if (isWebUrl(url)) this.services.openWindow(this.profile, url);
  }

  adoptPopup(contents: WebContents | undefined, background: boolean, opener: Tab): WebContents {
    const position = this.tabs.all.indexOf(opener) + 1;
    return this.tabs.create({ ...(contents ? { adopted: contents } : {}), activate: !background, group: opener.group, position }).contents;
  }

  notify(text: string, action: Pick<Notice, 'popupUrl' | 'panel' | 'update'> = {}): void {
    if (this.notices.some((n) => n.text === text && n.popupUrl === action.popupUrl)) return;
    this.notices = [...this.notices, { id: randomUUID(), text, ...action }].slice(-MAX_NOTICES);
    this.push();
  }

  dismissNotice(id: string): void {
    this.notices = this.notices.filter((n) => n.id !== id);
    this.push();
  }

  openBlockedPopup(id: string): void {
    const notice = this.notices.find((n) => n.id === id);
    this.dismissNotice(id);
    if (notice?.popupUrl && isWebUrl(notice.popupUrl)) this.tabs.create({ target: { url: notice.popupUrl, upgraded: false } });
  }
}
