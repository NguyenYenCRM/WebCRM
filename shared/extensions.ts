/** Tiện ích mở rộng kiểu Chrome. Preload nạp file này nên nó không được kéo theo thư viện nào. */
export const EXTENSION_CHANNELS = {
  list: 'webcrm:extensions-list',
  prepare: 'webcrm:extensions-prepare',
  confirm: 'webcrm:extensions-confirm',
  cancel: 'webcrm:extensions-cancel',
  enable: 'webcrm:extensions-enable',
  pin: 'webcrm:extensions-pin',
  remove: 'webcrm:extensions-remove',
  options: 'webcrm:extensions-options',
  update: 'webcrm:extensions-update',
  activate: 'webcrm:extensions-activate',
  menu: 'webcrm:extensions-menu'
} as const;

export type ExtensionSource = 'store' | 'file';

export interface ExtensionItem {
  id: string;
  name: string;
  version: string;
  description: string;
  icon: string | null;
  source: ExtensionSource;
  enabled: boolean;
  /** Có nút riêng trên thanh công cụ. */
  pinned: boolean;
  hasOptions: boolean;
  /** Những gì tiện ích đọc hoặc làm được, viết cho người dùng. */
  permissions: string[];
  /** Phần của tiện ích mà WebCRM chưa chạy được. */
  limits: string[];
  error: string | null;
}

/** Tiện ích đã đọc xong, đang chờ người dùng xem quyền. */
export interface PendingExtension {
  token: string;
  name: string;
  version: string;
  description: string;
  icon: string | null;
  permissions: string[];
  limits: string[];
  /** Phiên bản đang cài, khi đây là bản thay thế. */
  replaces: string | null;
}

export interface ToolbarExtension {
  id: string;
  title: string;
  icon: string | null;
  badge: string;
  badgeColor: string | null;
  pinned: boolean;
}

export interface ExtensionsState {
  items: ToolbarExtension[];
  /** Mã tiện ích của trang Chrome Web Store đang mở, khi chưa cài. */
  offer: string | null;
}
export const NO_EXTENSIONS: ExtensionsState = { items: [], offer: null };

export interface Anchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExtensionsApi {
  extensions: {
    list(): Promise<ExtensionItem[]>;
    /** Tải hoặc mở tiện ích mà chưa cài. null khi người dùng đóng hộp chọn file. */
    prepare(source: 'store' | 'file' | 'folder', address?: string): Promise<PendingExtension | null>;
    confirm(token: string): Promise<void>;
    cancel(token: string): Promise<void>;
    setEnabled(id: string, enabled: boolean): Promise<void>;
    setPinned(id: string, pinned: boolean): Promise<void>;
    /** false khi người dùng đổi ý. */
    remove(id: string): Promise<boolean>;
    openOptions(id: string): Promise<void>;
    /** null khi đang là bản mới nhất. */
    findUpdate(id: string): Promise<PendingExtension | null>;
    activate(id: string, anchor: Anchor): Promise<void>;
    /** Không có `id`: danh sách mọi tiện ích. */
    showMenu(id: string | null, anchor: Anchor): Promise<void>;
  };
}

/** Mã trong liên kết Chrome Web Store, hoặc chính mã 32 chữ cái. */
export function storeId(text: string): string | null {
  const value = text.trim();
  if (/^[a-p]{32}$/.test(value)) return value;
  if (!URL.canParse(value)) return null;
  const { protocol, hostname, pathname } = new URL(value);
  if (protocol !== 'https:') return null;
  const inStore = hostname === 'chromewebstore.google.com' || (hostname === 'chrome.google.com' && pathname.startsWith('/webstore/'));
  return inStore ? (/\/detail\/(?:[^/]+\/)?([a-p]{32})(?:\/|$)/.exec(pathname)?.[1] ?? null) : null;
}
