import { randomUUID } from 'node:crypto';
import { dialog, WebContentsView, type BaseWindow, type NavigationEntry, type Session, type WebContents, type WebPreferences } from 'electron';
import type { SafetyCategory } from '../../shared/safety';
import type { InternalPage, Notice, TabError, TabState } from '../../shared/types';
import type { ClosedTab, ProfileContext } from './data-port';
import { decideNavigation, httpFallback, isWebUrl, type Target } from './navigation-manager';
import { INTERNAL_TITLES, internalPage, NEW_TAB_URL } from './internal-pages';
import { nextZoom } from './page-tools';
import { fetchIcon } from './site-icon';
import { isPdfContent, isPdfViewer, showsPdf, zoomPdf } from './pdf-viewer';
import { decisionFor, webOrigin } from './permission-manager';
import { readPage, type ReaderPage } from './tools/reader';
import { allEntries, restoreEntries } from './tab-history';

const USER_ACTIVATION_MS = 5000;
const UNLOAD_TIMEOUT_MS = 3000;
const ERR_ABORTED = -3;

export type OpenDisposition = 'foreground' | 'background' | 'window';

export interface TabHost {
  readonly window: BaseWindow;
  readonly profile: ProfileContext;
  readonly session: Session;
  /** Tab đóng cùng cửa sổ và sẽ tự mở lại lần sau thì không vào danh sách vừa đóng. */
  readonly closingWithSession: boolean;
  onTabChanged(tab: Tab): void;
  onTabDestroyed(tab: Tab): void;
  onTabCloseCancelled(tab: Tab): void;
  onHtmlFullscreen(tab: Tab, on: boolean): void;
  openUrl(url: string, disposition: OpenDisposition, opener: Tab): void;
  /** Nhận webContents do Chromium tạo cho window.open và gắn vào một tab mới. */
  adoptPopup(contents: WebContents | undefined, background: boolean, opener: Tab): WebContents;
  notify(text: string, action?: Pick<Notice, 'popupUrl' | 'panel'>): void;
  /** Trang đã rời đi: các yêu cầu quyền đang chờ không còn giá trị. */
  onPageLeft(contents: WebContents): void;
  onVisited(): void;
  /** Favicon vừa tải xong, để bổ sung cho dấu trang của chính trang này. */
  onFavicon(url: string, icon: string): void;
  attachPageHandlers(tab: Tab): void;
  /** Lý do trang này bị chặn, hoặc null khi được mở. */
  blockReason(url: string): SafetyCategory | null;
  /** Trang lỗi có thể do DNS của mạng: cho biết có đổi được DNS để mở lại không; null khi lỗi không liên quan. */
  rescueDns(url: string, code: number): Promise<boolean> | null;
  /** Cửa sổ quảng cáo mà trang mượn cú bấm của người dùng để mở. */
  isAdPopup(url: string, opener: string): boolean;
}

/**
 * Cấu hình bảo mật cho mọi trang web. Website không nhận API nào của WebCRM: phần nhận ra ô đăng nhập
 * (electron/preload/page.ts, gắn ở SessionManager) chạy trong thế giới riêng và không đưa gì vào trang.
 */
export function tabWebPreferences(session: Session): WebPreferences {
  return {
    session,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    // Trong sandbox, mục này không cho khung nhúng dùng Node.js mà chỉ nạp page.ts, vì nhiều trang để ô đăng nhập trong khung nhúng.
    nodeIntegrationInSubFrames: true,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    safeDialogs: true,
    // Tab tự chuyển con trỏ; nếu để mặc định, trang tab mới sẽ giành chỗ gõ của thanh địa chỉ.
    focusOnNavigation: false,
    spellcheck: false
  };
}

function originOf(url: string): string {
  return URL.canParse(url) ? new URL(url).origin : '';
}

/** Một tab sở hữu đúng một WebContentsView và chịu trách nhiệm giải phóng nó. */
export class Tab {
  readonly id: string;
  readonly view: WebContentsView;
  pinned = false;
  group: string | null = null;
  /** Lần cuối tab còn được nhìn thấy. */
  seenAt = Date.now();
  /** Đã gõ vào trang này (có thể còn chữ chưa gửi) hoặc đang chia sẻ màn hình, nên tab không được cho ngủ. */
  keepAwake = false;
  /** Bài đang hiện ở chế độ đọc; trang gốc vẫn còn nguyên bên dưới. */
  reader: ReaderPage | null = null;

  private favicon: string | null = null;
  /** Chromium không báo lại favicon khi Back/Forward, nên phải nhớ theo website. */
  private siteIcons = new Map<string, string>();
  private error: TabError | null = null;
  private upgradedUrl: string | null = null;
  /** Địa chỉ đã kiểm tra DNS, để mỗi lần mở chỉ thử lại một lần. */
  private dnsChecked: { url: string; switched: boolean } | null = null;
  /** Địa chỉ vừa yêu cầu, dùng khi Chromium chưa kịp bắt đầu điều hướng. */
  private requestedUrl = '';
  /** Địa chỉ của trang đang thật sự hiện, khác getURL() khi trang mới còn đang tải. */
  private committedUrl = '';
  private finding: TabState['find'] = null;
  private lastGestureAt = 0;
  private closing = false;
  /** Lúc trang đang mở bắt đầu tải. */
  pageStartedAt = 0;
  /** Tab khôi phục nhưng chưa mở tới: chỉ tải khi người dùng chuyển sang. */
  private sleeping: { entries: NavigationEntry[]; index: number; title: string } | null = null;
  private closeTimer: NodeJS.Timeout | null = null;
  private faviconRequest = 0;

  constructor(private host: TabHost, private adopted?: WebContents, id: string = randomUUID()) {
    this.id = id;
    this.view = new WebContentsView({
      ...(adopted ? { webContents: adopted } : {}),
      webPreferences: tabWebPreferences(host.session)
    });
    this.view.setVisible(false);
    this.view.setBackgroundColor('#ffffff');
    this.bindEvents();
    host.profile.data.trackHistory(this.contents);
    host.attachPageHandlers(this);
  }

  get contents(): WebContents {
    return this.view.webContents;
  }

  get destroyed(): boolean {
    // Sau khi webContents bị hủy, Electron có thể trả về undefined.
    return !this.view.webContents || this.view.webContents.isDestroyed();
  }

  /** Chưa mở trang nào: tab sinh ra chỉ để tải file. */
  get isBlank(): boolean {
    return allEntries(this.contents.navigationHistory).every((e) => e.url === '' || e.url === 'about:blank');
  }

  /** Favicon đang hiện, chỉ khi thuộc về trang hiện tại. */
  get icon(): string | null {
    return this.favicon;
  }

  /** Tab đang hiện một file PDF bằng trình đọc của Chromium. */
  get isPdf(): boolean {
    return !this.destroyed && !this.error && showsPdf(this.contents);
  }

  get showsError(): boolean {
    return this.error !== null;
  }

  get page(): InternalPage | null {
    // Cửa sổ con do website mở chưa có địa chỉ, không phải trang tab mới.
    if (this.error || (this.adopted && !this.committedUrl)) return null;
    return internalPage(this.committedUrl || this.currentUrl);
  }

  get currentUrl(): string {
    return this.error?.url ?? this.sleeping?.entries[this.sleeping.index]?.url ?? (this.contents.getURL() || this.requestedUrl);
  }

  state(): TabState {
    const wc = this.contents;
    const url = this.currentUrl;
    const internal = internalPage(url);
    return {
      id: this.id,
      title: internal ? INTERNAL_TITLES[internal] : (!this.error && (this.sleeping?.title ?? wc.getTitle())) || url,
      url: internal === 'newtab' ? '' : url,
      favicon: internal || this.error ? null : this.favicon,
      loading: wc.isLoadingMainFrame(),
      canGoBack: this.isBlocked || (this.sleeping ? this.sleeping.index > 0 : wc.navigationHistory.canGoBack()),
      canGoForward: wc.navigationHistory.canGoForward(),
      pinned: this.pinned,
      group: this.group,
      asleep: this.asleep,
      reader: this.reader !== null,
      audible: wc.isCurrentlyAudible(),
      muted: wc.isAudioMuted(),
      error: this.error,
      page: this.page,
      zoom: this.zoom,
      find: this.finding
    };
  }

  /**
   * Trang bị chặn thì không được tải: giao diện vẽ trang cảnh báo lên trên, trang trước đó còn nguyên bên dưới
   * để quay lại đúng chỗ đang xem.
   */
  private blocks(url: string): boolean {
    const category = this.host.blockReason(url);
    if (!category) return false;
    this.host.onPageLeft(this.contents);
    this.finding = null;
    this.closeReader();
    this.error = { code: 0, description: '', url, kind: 'blocked', category };
    this.host.onTabChanged(this);
    return true;
  }

  get asleep(): boolean {
    return this.sleeping !== null;
  }

  async toggleReader(): Promise<void> {
    if (this.reader) this.reader = null;
    else {
      const url = this.contents.getURL();
      const page = await readPage(this.contents);
      if (this.destroyed || this.contents.getURL() !== url) return;
      if (!page) return this.host.notify('Trang này không có bài viết nào để đọc.');
      this.reader = page;
    }
    this.host.onTabChanged(this);
  }

  private closeReader(): void {
    this.reader = null;
  }

  get isBlocked(): boolean {
    return this.error?.kind === 'blocked';
  }

  /** Rời trang cảnh báo, về trang đang xem trước đó. */
  leaveBlocked(): void {
    if (!this.isBlocked) return;
    // Trang bên dưới có thể chính là trang vừa bị chặn, ví dụ khi người dùng mới bật lại tính năng.
    if (!this.committedUrl || this.host.blockReason(this.committedUrl)) return this.loadNewTab();
    this.error = null;
    this.host.onTabChanged(this);
  }

  load(target: Target): void {
    this.sleeping = null;
    if (this.blocks(target.url)) return;
    this.requestedUrl = target.url;
    this.upgradedUrl = target.upgraded ? target.url : null;
    this.dnsChecked = null;
    // Lỗi tải được xử lý ở did-fail-load; promise chỉ cần được bắt lại.
    this.contents.loadURL(target.url).catch(() => undefined);
  }

  loadNewTab(): void {
    this.load({ url: NEW_TAB_URL, upgraded: false });
  }

  restore(entries: NavigationEntry[], index: number): void {
    if (entries.length === 0) return this.loadNewTab();
    const safeIndex = Math.min(Math.max(index, 0), entries.length - 1);
    if (this.blocks(entries[safeIndex]!.url)) return;
    restoreEntries(this.contents, entries, safeIndex).catch(() => undefined);
  }

  /** Giữ chỗ cho tab khôi phục mà chưa tải trang, để mở lại nhiều tab không tốn bộ nhớ. */
  restoreAsleep(entries: NavigationEntry[], index: number, title: string, icon: string | null = null): void {
    this.favicon = icon;
    if (entries[index]) this.sleeping = { entries, index, title };
    else this.loadNewTab();
  }

  wake(): void {
    const saved = this.sleeping;
    this.sleeping = null;
    if (saved) this.restore(saved.entries, saved.index);
  }

  /** Quên các trang đã đi qua, giữ lại trang đang mở. */
  forgetHistory(): void {
    if (this.sleeping) {
      const { entries, index, title } = this.sleeping;
      this.sleeping = { entries: entries.slice(index, index + 1), index: 0, title };
    } else this.contents.navigationHistory.clear();
    this.host.onTabChanged(this);
  }

  snapshot(position: number): ClosedTab {
    if (this.sleeping) return { ...this.sleeping, pinned: this.pinned, position };
    const history = this.contents.navigationHistory;
    return {
      entries: allEntries(history),
      index: history.getActiveIndex(),
      title: this.state().title,
      pinned: this.pinned,
      position
    };
  }

  back(): void {
    if (this.isBlocked) this.leaveBlocked();
    else if (!this.blocksOffset(-1) && this.contents.navigationHistory.canGoBack()) this.contents.navigationHistory.goBack();
  }

  forward(): void {
    if (!this.blocksOffset(1) && this.contents.navigationHistory.canGoForward()) this.contents.navigationHistory.goForward();
  }

  private blocksOffset(offset: number): boolean {
    const history = this.contents.navigationHistory;
    const entry = allEntries(history)[history.getActiveIndex() + offset];
    return entry !== undefined && this.blocks(entry.url);
  }

  reload(ignoreCache = false): void {
    if (this.error) this.load({ url: this.error.url, upgraded: false });
    else if (this.blocks(this.currentUrl)) return;
    else if (ignoreCache) this.contents.reloadIgnoringCache();
    else this.contents.reload();
  }

  stop(): void {
    this.contents.stop();
  }

  toggleMute(): void {
    this.contents.setAudioMuted(!this.contents.isAudioMuted());
    this.host.onTabChanged(this);
  }

  get zoom(): number {
    return Math.round(this.contents.getZoomFactor() * 100);
  }

  /** Chromium nhớ mức thu phóng theo từng website. */
  setZoom(change: 'in' | 'out' | 'reset'): void {
    if (this.page) return;
    // Thu phóng của trang không tác động tới nội dung PDF; phải dùng thu phóng của trình đọc.
    if (this.isPdf) return zoomPdf(this.contents, change);
    this.contents.setZoomFactor((change === 'reset' ? 100 : nextZoom(this.zoom, change)) / 100);
    this.host.onTabChanged(this);
  }

  find(text: string, forward: boolean, fresh: boolean): void {
    if (!text) return this.stopFind();
    if (!this.page && !this.error) this.contents.findInPage(text, { forward, findNext: fresh });
  }

  stopFind(): void {
    if (this.destroyed) return;
    this.contents.stopFindInPage('keepSelection');
    if (!this.finding) return;
    this.finding = null;
    this.host.onTabChanged(this);
  }

  /** Đóng có hỏi trang (beforeunload). Trang bị treo sẽ bị buộc đóng sau vài giây. */
  requestClose(): void {
    if (this.destroyed || this.closing) return;
    this.closing = true;
    this.closeTimer = setTimeout(() => this.destroy(), UNLOAD_TIMEOUT_MS);
    this.contents.close({ waitForBeforeUnload: true });
  }

  /** Đóng ngay, không hỏi. */
  destroy(): void {
    this.clearCloseTimer();
    if (!this.destroyed) this.contents.close();
  }

  private clearCloseTimer(): void {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
  }

  /** Khung nhúng bị chặn thì để trống, chỉ khung chính mới hiện trang cảnh báo. */
  private refuses(url: string, isMainFrame: boolean): boolean {
    return isMainFrame ? this.blocks(url) : this.host.blockReason(url) !== null;
  }

  /** Thử http:// khi https:// do WebCRM tự thêm không kết nối được, rồi mới hiện trang lỗi. */
  private fail(error: TabError, upgraded: boolean): void {
    const fallback = upgraded ? httpFallback(error.url, error.code) : null;
    const switched = this.dnsChecked?.switched ?? false;
    if (fallback) {
      this.load({ url: fallback, upgraded: false });
      this.dnsChecked = { url: fallback, switched };
      return;
    }
    this.error = switched ? { ...error, dns: 'tried' } : error;
    this.host.onTabChanged(this);
  }

  private bindEvents(): void {
    const wc = this.contents;
    const changed = (): void => {
      if (!this.destroyed) this.host.onTabChanged(this);
    };

    wc.on('did-start-loading', changed);
    wc.on('did-stop-loading', changed);
    wc.on('page-title-updated', () => {
      changed();
      this.host.onVisited();
    });
    wc.on('audio-state-changed', changed);
    wc.on('zoom-changed', (_e, direction) => this.setZoom(direction));
    wc.on('found-in-page', (_e, { matches, activeMatchOrdinal }) => {
      this.finding = { matches, active: activeMatchOrdinal };
      changed();
    });

    wc.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument) return;
      // Những đường không qua các bước kiểm tra khác, ví dụ trang tự gọi history.back().
      if (this.blocks(details.url)) {
        setImmediate(() => { if (!this.destroyed) wc.stop(); });
        return;
      }
      this.host.onPageLeft(wc);
      this.pageStartedAt = Date.now();
      this.error = null;
      this.finding = null;
      this.closeReader();
      changed();
    });
    wc.on('did-navigate', (_e, url) => {
      this.committedUrl = url;
      this.keepAwake = false;
      this.favicon = this.siteIcons.get(originOf(url)) ?? null;
      this.faviconRequest++;
      this.upgradedUrl = null;
      this.dnsChecked = null;
      changed();
      this.host.onVisited();
    });
    wc.on('did-navigate-in-page', (_e, _url, isMainFrame) => {
      if (isMainFrame) this.closeReader();
      changed();
      this.host.onVisited();
    });
    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === ERR_ABORTED) return;
      const upgraded = this.upgradedUrl === url;
      this.upgradedUrl = null;
      const error: TabError = { code, description, url, kind: code <= -200 && code > -300 ? 'certificate' : 'network' };
      const rescue = this.dnsChecked?.url === url ? null : this.host.rescueDns(url, code);
      if (!rescue) return this.fail(error, upgraded);
      const checking: TabError = { ...error, dns: 'checking' };
      this.error = checking;
      changed();
      void rescue.catch(() => false).then((switched) => {
        // Người dùng đã đi nơi khác trong lúc chờ.
        if (this.destroyed || this.error !== checking) return;
        if (switched) this.load({ url, upgraded });
        this.dnsChecked = { url, switched };
        if (!switched) this.fail(error, upgraded);
      });
    });
    wc.on('render-process-gone', (_e, details) => {
      if (this.destroyed || details.reason === 'clean-exit') return;
      this.error = { code: details.exitCode, description: details.reason, url: wc.getURL() || NEW_TAB_URL, kind: 'crashed' };
      changed();
    });
    wc.on('page-favicon-updated', (_e, urls) => void this.fetchFavicon(urls));

    wc.on('will-frame-navigate', (details) => {
      if (isPdfContent(details.frame?.parent?.url, details.url)) return;
      if (this.refuses(details.url, details.isMainFrame)) return details.preventDefault();
      if (!isPdfViewer(details.url) && decideNavigation(wc.getURL(), details.url, details.isMainFrame) === 'allow') return;
      details.preventDefault();
      if (details.isMainFrame) this.host.notify('Đã chặn một liên kết không mở được trong trình duyệt.');
    });
    wc.on('will-redirect', (details) => {
      if (this.refuses(details.url, details.isMainFrame) || decideNavigation(wc.getURL(), details.url, details.isMainFrame) !== 'allow') details.preventDefault();
    });

    wc.on('input-event', (_e, input) => {
      if (input.type === 'char') this.keepAwake = true;
      if (input.type === 'mouseDown' || input.type === 'mouseUp' || input.type === 'rawKeyDown' || input.type === 'touchEnd') {
        this.lastGestureAt = Date.now();
      }
    });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      const decision = url === '' || url === 'about:blank' ? 'allow' : decideNavigation(wc.getURL(), url, true);
      if (decision !== 'allow' || this.host.isAdPopup(url, wc.getURL())) return { action: 'deny' };
      const origin = webOrigin(wc.getURL());
      const { store, prefs } = this.host.profile;
      const popups = origin ? decisionFor(store, prefs, origin, 'popups') : 'ask';
      if (popups !== 'allow' && Date.now() - this.lastGestureAt > USER_ACTIVATION_MS) {
        if (popups === 'ask') this.host.notify('Đã chặn một cửa sổ bật lên.', isWebUrl(url) ? { popupUrl: url } : undefined);
        return { action: 'deny' };
      }
      // Mỗi lần người dùng bấm chỉ mở được một cửa sổ.
      this.lastGestureAt = 0;
      if (this.host.blockReason(url)) {
        this.host.openUrl(url, disposition === 'background-tab' ? 'background' : 'foreground', this);
        return { action: 'deny' };
      }
      return {
        action: 'allow',
        outlivesOpener: true,
        createWindow: (options) =>
          this.host.adoptPopup((options as { webContents?: WebContents }).webContents, disposition === 'background-tab', this)
      };
    });

    wc.on('will-prevent-unload', (event) => {
      this.clearCloseTimer();
      const choice = dialog.showMessageBoxSync(this.host.window, {
        type: 'question',
        message: 'Rời khỏi trang này?',
        detail: 'Những thay đổi bạn chưa lưu có thể bị mất.',
        buttons: ['Rời khỏi', 'Ở lại'],
        defaultId: 1,
        cancelId: 1
      });
      if (choice === 0) event.preventDefault();
      else if (this.closing) {
        this.closing = false;
        this.host.onTabCloseCancelled(this);
      }
    });
    wc.on('enter-html-full-screen', () => this.host.onHtmlFullscreen(this, true));
    wc.on('leave-html-full-screen', () => this.host.onHtmlFullscreen(this, false));
    wc.once('destroyed', () => {
      this.clearCloseTimer();
      this.host.onPageLeft(wc);
      this.host.onTabDestroyed(this);
    });
  }

  /** Tải favicon qua session của hồ sơ, rồi đưa cho giao diện dưới dạng data: URL. */
  private async fetchFavicon(urls: string[]): Promise<void> {
    const request = ++this.faviconRequest;
    for (const url of urls.slice(0, 4)) {
      const icon = await fetchIcon(this.host.session, url);
      if (request !== this.faviconRequest || this.destroyed) return;
      if (icon) {
        this.favicon = icon;
        this.host.onFavicon(this.contents.getURL(), icon);
        this.siteIcons.set(originOf(this.contents.getURL()), icon);
        this.host.onTabChanged(this);
        return;
      }
    }
  }
}
