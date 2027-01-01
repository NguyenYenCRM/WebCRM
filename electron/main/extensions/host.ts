import { join, normalize, sep } from 'node:path';
import { ipcMain, nativeImage, type BaseWindow, type BrowserWindow, type ContextMenuParams, type Extension, type MenuItem, type Session, type Size, type WebContents } from 'electron';
import { ElectronChromeExtensions } from 'electron-chrome-extensions';
import type { Anchor, ToolbarExtension } from '../../../shared/extensions';
import { hasApi, mayAccess, openableUrl, visibleTab, type TabDetails } from './access';
import type { Manifest } from './manifest';

/** Những việc tiện ích nhờ trình duyệt làm. Chỉ chạm tới cửa sổ thường của đúng hồ sơ. */
export interface ExtensionBrowser {
  tabs(): { contents: WebContents; window: BaseWindow; active: boolean; pinned: boolean; index: number }[];
  openTab(url: string | undefined, active: boolean, windowId?: number): [WebContents, BaseWindow];
  openWindow(url?: string): BaseWindow;
  activate(contents: WebContents): void;
  close(contents: WebContents): void;
  closeWindow(window: BaseWindow): void;
  askPermissions(name: string, permissions: string[]): Promise<boolean>;
  /** Hình, chữ hoặc màu của một nút đã đổi. */
  buttonsChanged(): void;
  listChanged(): void;
}

export const extensionsOf = (session: Session): Electron.Extensions =>
  // Electron 32 đặt các hàm này thẳng trên Session.
  session.extensions ?? (session as unknown as Electron.Extensions);
export const MODERN = Number(process.versions.electron?.split('.')[0]) >= 35;

type Icon = { path?: string | Record<string, string>; imageData?: string | Record<string, string> };
interface ActionDetails { title?: string; text?: string; color?: string | number[]; icon?: Icon; iconModified?: number }
interface RouterEvent { type?: string; sender?: WebContents; senderFrame?: { url: string } | null; serviceWorker?: { scope: string } }
type Callback = (event: { extension: Extension }, ...args: unknown[]) => unknown;
interface Listener { type?: string; extensionId: string; host?: WebContents }

/** Phần bên trong của electron-chrome-extensions 4.10.0 mà lớp này dựa vào. Đổi phiên bản thì phải chạy lại tests/e2e/extensions.mts. */
interface Internals {
  ctx: {
    router: {
      handlers: Map<string, { callback: Callback }>;
      listeners: Map<string, Listener[]>;
      onExtensionMessage(event: RouterEvent, extensionId: string | undefined, name: string, ...args: unknown[]): Promise<unknown>;
      addListener(listener: Listener, extensionId: string, name: string): void;
      sendEvent(target: string | undefined, name: string, ...args: unknown[]): void;
    };
  };
  api: {
    browserAction: {
      actionMap: Map<string, ActionDetails & { tabs: Record<string, ActionDetails> }>;
      observers: Set<{ isDestroyed(): boolean; send(): void }>;
      activateClick(details: { extensionId: string; tabId: number; anchorRect: Anchor }): void;
    };
  };
}

// Thư viện tự tìm file preload trong node_modules, thứ không có trong bản đóng gói; WebCRM đăng ký file của mình.
(ElectronChromeExtensions.prototype as unknown as { prependPreload(): Promise<void> }).prependPreload = async () => undefined;

let typed = false;
/** Electron 32 không ghi loại nơi gửi; thư viện cần biết để gửi sự kiện trở lại. */
function fillEventType(): void {
  if (typed || MODERN) return;
  typed = true;
  for (const channel of ['crx-add-listener', 'crx-remove-listener']) {
    ipcMain.on(channel, (event) => void ((event as unknown as RouterEvent).type ??= 'frame'));
  }
}

const manifestOf = (extension: Extension): Manifest => extension.manifest as Manifest;

/** Nối các tiện ích của một hồ sơ với tab, cửa sổ và thanh công cụ của WebCRM. */
export class ExtensionHost {
  private library: ElectronChromeExtensions;
  private inside: Internals;
  private icons = new Map<string, { key: string; image: string | null }>();
  /** Tab mà người dùng vừa bấm nút tiện ích: tiện ích được biết địa chỉ của riêng tab đó. */
  private clicked = new Map<string, number>();
  private popup: BrowserWindow | null = null;

  constructor(private session: Session, private browser: ExtensionBrowser) {
    fillEventType();
    this.library = new ElectronChromeExtensions({
      session,
      createTab: async ({ url, active, windowId }) => browser.openTab(url, active !== false, windowId),
      selectTab: (contents) => browser.activate(contents),
      removeTab: (contents) => {
        if (!contents.isDestroyed()) browser.close(contents);
      },
      createWindow: async ({ url }) => browser.openWindow(Array.isArray(url) ? url[0] : url),
      removeWindow: (window) => browser.closeWindow(window),
      assignTabDetails: (details, contents) => {
        const tab = browser.tabs().find((t) => t.contents === contents);
        if (tab) Object.assign(details, { index: tab.index, pinned: tab.pinned });
        // Tên quen thuộc giúp tiện ích biết đây là trang nó không được chạm vào.
        if (/^(webcrm:|$)/.test(details.url ?? '')) details.url = 'chrome://newtab/';
      },
      requestPermissions: async (extension, { permissions = [], origins = [] }: { permissions?: string[]; origins?: string[] }) => {
        // Chromium không nhận thêm website sau khi cài, nên không hứa điều không làm được.
        if (!origins.every((o) => mayAccess(manifestOf(extension), o.replace('*://', 'https://').replace('://*', '://a')))) return false;
        return permissions.length === 0 || browser.askPermissions(extension.name, permissions);
      }
    });
    this.inside = this.library as unknown as Internals;
    this.guard();
    this.registerPreload();
    this.inside.api.browserAction.observers.add({ isDestroyed: () => false, send: () => browser.buttonsChanged() });
    this.library.on('browser-action-popup-created', ({ browserWindow }: { browserWindow?: BrowserWindow }) => this.adoptPopup(browserWindow));
    for (const { contents, window, active } of browser.tabs()) {
      this.addTab(contents, window);
      if (active) this.selectTab(contents);
    }
  }

  private registerPreload(): void {
    const filePath = join(__dirname, '../preload/extension.js');
    if (!MODERN) {
      const old = this.session as unknown as { getPreloads(): string[]; setPreloads(paths: string[]): void };
      return old.setPreloads([...old.getPreloads(), filePath]);
    }
    this.session.registerPreloadScript({ type: 'frame', filePath });
    this.session.registerPreloadScript({ type: 'service-worker', filePath });
  }

  addTab(contents: WebContents, window: BaseWindow): void {
    contents.setMaxListeners(40);
    this.library.addTab(contents, window);
  }

  selectTab(contents: WebContents): void {
    this.library.selectTab(contents);
  }

  /** Thư viện chỉ kiểm tra quyền nativeMessaging; phần còn lại được kiểm tra ở đây. */
  private guard(): void {
    const { router } = this.inside.ctx;
    const find = (id: string): Extension | null => extensionsOf(this.session).getExtension(id);

    const receive = router.onExtensionMessage.bind(router);
    router.onExtensionMessage = async (event, id, name, ...args) => {
      event.type ??= 'frame';
      const from = event.type === 'service-worker' ? event.serviceWorker?.scope : event.senderFrame?.url;
      const extension = id ? find(id) : null;
      if (!extension || !from?.startsWith(`chrome-extension://${id}/`)) throw new Error('Yêu cầu không đến từ tiện ích');
      if (!hasApi(manifestOf(extension), name)) throw new Error(`${name}: tiện ích chưa khai báo quyền này`);
      return receive(event, id, name, ...args);
    };
    const listen = router.addListener.bind(router);
    router.addListener = (listener, id, name) => {
      if (listener.host && !listener.host.getURL().startsWith(`chrome-extension://${id}/`)) return;
      const extension = find(id);
      if (extension && hasApi(manifestOf(extension), name)) listen(listener, id, name);
    };

    const wrap = (names: string[], change: (run: Callback) => Callback): void => {
      for (const name of names) {
        const handler = router.handlers.get(name);
        if (!handler) throw new Error(`Thư viện tiện ích thiếu ${name}`);
        handler.callback = change(handler.callback);
      }
    };
    const see = (extension: Extension, tab: unknown): unknown => (tab ? this.seenBy(extension, tab as TabDetails) : tab);
    wrap(['tabs.get', 'tabs.getCurrent', 'tabs.getAllInWindow', 'tabs.query', 'tabs.create', 'tabs.update'], (run) => async (event, ...args) => {
      const result = await run(event, ...args);
      return Array.isArray(result) ? result.map((t) => see(event.extension, t)) : see(event.extension, result);
    });
    wrap(['tabs.create', 'tabs.update', 'windows.create'], (run) => (event, ...args) => {
      for (const url of args.flatMap((a) => (a && typeof a === 'object' ? (a as { url?: string | string[] }).url ?? [] : []))) {
        if (!openableUrl(event.extension.id, url)) throw new Error('Tiện ích không được mở địa chỉ này');
      }
      return run(event, ...args);
    });
    wrap(['tabs.insertCSS'], (run) => (event, id, ...rest) => {
      const tab = this.browser.tabs().find((t) => t.contents.id === id);
      if (tab && mayAccess(manifestOf(event.extension), tab.contents.getURL())) return run(event, id, ...rest);
      return undefined;
    });
    wrap(['cookies.get', 'cookies.set', 'cookies.remove'], (run) => (event, details) => {
      if (!mayAccess(manifestOf(event.extension), String((details as { url?: string })?.url))) throw new Error('Tiện ích không có quyền với website này');
      return run(event, details);
    });
    wrap(['cookies.getAll'], (run) => async (event, details) =>
      ((await run(event, details ?? {})) as { domain: string }[]).filter((c) => this.mayReadCookie(event.extension, c.domain)));

    const send = router.sendEvent.bind(router);
    router.sendEvent = (target, name, ...args) => {
      const ids = target ? [target] : new Set((router.listeners.get(name) ?? []).map((l) => l.extensionId));
      for (const id of ids) {
        const extension = find(id);
        if (!extension) continue;
        if (name === 'cookies.onChanged' && !this.mayReadCookie(extension, (args[0] as { cookie: { domain: string } }).cookie.domain)) continue;
        if (name.startsWith('webNavigation.') && !hasApi(manifestOf(extension), name)) continue;
        send(id, name, ...(name.startsWith('tabs.on') || name === 'browserAction.onClicked' || name === 'contextMenus.onClicked'
          ? args.map((a) => (a && typeof a === 'object' && ('url' in a || 'title' in a) ? this.seenBy(extension, a as TabDetails, args[0]) : a))
          : args));
      }
    };
  }

  private seenBy(extension: Extension, tab: TabDetails, updatedId?: unknown): TabDetails {
    const id = tab.id ?? updatedId;
    const contents = this.browser.tabs().find((t) => t.contents.id === id)?.contents;
    // changeInfo của tabs.onUpdated không kèm địa chỉ đầy đủ, nên xét theo trang đang mở.
    const known = { ...tab, url: tab.url ?? contents?.getURL() ?? '' };
    const shown = visibleTab(manifestOf(extension), known, id !== undefined && this.clicked.get(extension.id) === id);
    if (!('url' in tab)) delete (shown as { url?: string }).url;
    return shown;
  }

  private mayReadCookie(extension: Extension, domain: string): boolean {
    return mayAccess(manifestOf(extension), `https://${domain.replace(/^\./, '')}/`) || mayAccess(manifestOf(extension), `http://${domain.replace(/^\./, '')}/`);
  }

  // ---- Thanh công cụ -------------------------------------------------------

  toolbar(id: string, name: string, pinned: boolean, contentsId: number | null): ToolbarExtension {
    const action = this.inside.api.browserAction.actionMap.get(id);
    const own = contentsId === null ? undefined : action?.tabs[contentsId];
    const details = { ...action, ...own };
    const color = details.color;
    return {
      id, pinned,
      title: String(details.title || name).slice(0, 300),
      badge: String(details.text ?? '').slice(0, 6),
      badgeColor: Array.isArray(color) ? `rgb(${color.slice(0, 3).map(Number).join(' ')})` : typeof color === 'string' && /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(color) ? color : null,
      icon: this.icon(id, own?.icon ? own : action)
    };
  }

  /** null: tiện ích không đặt hình cho nút, nơi gọi dùng biểu tượng chung. */
  private icon(id: string, details: ActionDetails | undefined): string | null {
    if (!details?.icon) return null;
    const { path, imageData } = details.icon;
    const key = JSON.stringify([path, details.iconModified]);
    const cached = this.icons.get(`${id} ${key}`);
    if (cached) return cached.image;
    const pick = (v: string | Record<string, string>): string | undefined =>
      typeof v === 'string' ? v : v[Object.keys(v).sort((a, b) => Number(a) - Number(b)).find((s) => Number(s) >= 32) ?? Object.keys(v).at(-1) ?? ''];
    let image: string | null = null;
    try {
      const root = extensionsOf(this.session).getExtension(id)?.path;
      const file = path && pick(path);
      const data = imageData && pick(imageData);
      if (data) image = small(nativeImage.createFromDataURL(data));
      else if (root && file) {
        const target = normalize(join(root, file.replace(/^chrome-extension:\/\/[a-p]+/, '')));
        if (target.startsWith(root + sep)) image = small(nativeImage.createFromPath(target));
      }
    } catch {
      image = null;
    }
    if (this.icons.size > 500) this.icons.clear();
    this.icons.set(`${id} ${key}`, { key, image });
    return image;
  }

  activate(id: string, contents: WebContents, anchor: Anchor): void {
    this.clicked.set(id, contents.id);
    contents.once('did-start-navigation', () => {
      if (this.clicked.get(id) === contents.id) this.clicked.delete(id);
    });
    this.library.selectTab(contents);
    this.inside.api.browserAction.activateClick({ extensionId: id, tabId: contents.id, anchorRect: anchor });
  }

  closePopup(): void {
    if (this.popup && !this.popup.isDestroyed()) this.popup.destroy();
    this.popup = null;
  }

  private adoptPopup(popup: BrowserWindow | undefined): void {
    if (!popup) return;
    this.popup = popup;
    const { webContents } = popup;
    this.confine(webContents);
    // Thư viện đợi Chromium báo cỡ trang rồi mới hiện cửa sổ, nhưng với trang của tiện ích lời báo có khi không tới. Khi đó tự đo.
    let measured = '';
    const timer = setInterval(() => {
      if (popup.isDestroyed()) return clearInterval(timer);
      if (webContents.isLoading()) return;
      void webContents.executeJavaScript(MEASURE).then((size: Size) => {
        if (popup.isDestroyed() || JSON.stringify(size) === measured) return;
        measured = JSON.stringify(size);
        webContents.emit('preferred-size-changed', {}, size);
      }, () => undefined);
    }, 150);
    popup.once('closed', () => clearInterval(timer));
    webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.key !== 'Escape') return;
      event.preventDefault();
      this.closePopup();
    });
  }

  /** Trang của tiện ích nằm ngoài tab: liên kết mở thành tab, và không rời khỏi tiện ích được. */
  confine(contents: WebContents): void {
    contents.setWindowOpenHandler(({ url }) => {
      const own = /^chrome-extension:\/\/([a-p]+)\//.exec(contents.getURL())?.[1] ?? '';
      if (openableUrl(own, url) && url !== 'about:blank') this.browser.openTab(url, true);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event) => {
      if (new URL(event.url).origin !== new URL(contents.getURL()).origin) event.preventDefault();
    });
  }

  menuItems(contents: WebContents, params: ContextMenuParams): MenuItem[] {
    return this.library.getContextMenuItems(contents, params);
  }
}

/** Cỡ vừa đủ cho nội dung, không phụ thuộc cỡ cửa sổ lúc đo. */
const MEASURE = `(() => {
  const html = document.documentElement, old = html.style.width;
  html.style.width = 'max-content';
  const width = Math.ceil(html.getBoundingClientRect().width);
  html.style.width = old;
  return { width, height: Math.ceil(Math.max(html.getBoundingClientRect().height, document.body?.scrollHeight ?? 0)) };
})()`;

const small = (image: Electron.NativeImage): string | null => (image.isEmpty() ? null : image.resize({ width: 32, height: 32, quality: 'best' }).toDataURL());
