/** Quyền mà phần chrome.* do WebCRM bổ sung phải tự kiểm tra, vì Chromium không kiểm tra thay. */
import { hostsOf, type Manifest } from './manifest';

/** Nhóm API và quyền phải khai báo trong manifest. */
const REQUIRED: Record<string, string> = {
  cookies: 'cookies', notifications: 'notifications', contextMenus: 'contextMenus', webNavigation: 'webNavigation'
};

export function hasApi(manifest: Manifest, name: string, granted: readonly string[] = []): boolean {
  const needed = REQUIRED[name.split('.')[0]!];
  return !needed || (manifest.permissions ?? []).includes(needed) || granted.includes(needed);
}

/** So khớp theo giao thức và tên miền, như cách Chrome xét quyền theo website. */
export function matchesHost(pattern: string, url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  if (pattern === '<all_urls>') return /^(https?|ftp|file):$/.test(protocol);
  const parts = /^(\*|[a-z-]+):\/\/(\*|(?:\*\.)?[^/*:]+)(?::(?:\d+|\*))?(?:\/|$)/.exec(pattern);
  if (!parts) return false;
  const [, scheme, host] = parts as unknown as [string, string, string];
  if (scheme === '*' ? !/^https?:$/.test(protocol) : `${scheme}:` !== protocol) return false;
  if (host === '*') return true;
  return host.startsWith('*.') ? hostname === host.slice(2) || hostname.endsWith(host.slice(1)) : hostname === host;
}

/** Mã chèn vào trang không cho phép phần nền đọc dữ liệu của trang đó, nên không tính content_scripts. */
export function mayAccess(manifest: Manifest, url: string): boolean {
  return hostsOf({ ...manifest, content_scripts: [] }).some((p) => matchesHost(p, url));
}

export type TabDetails = Record<string, unknown> & { id?: number; url?: string };

/** Che địa chỉ và tiêu đề tab với tiện ích không có quyền xem. */
export function visibleTab(manifest: Manifest, tab: TabDetails, clicked: boolean): TabDetails {
  if (clicked || (manifest.permissions ?? []).includes('tabs') || mayAccess(manifest, tab.url ?? '')) return tab;
  const { url: _url, title: _title, favIconUrl: _icon, pendingUrl: _pending, ...rest } = tab;
  return rest;
}

/** Tiện ích chỉ mở được website và trang của chính nó: không mở file trên máy hay trang nội bộ. */
export function openableUrl(extensionId: string, url: string): boolean {
  if (url === 'about:blank') return true;
  const base = `chrome-extension://${extensionId}/`;
  if (!URL.canParse(url, base)) return false;
  const { protocol, href } = new URL(url, base);
  return protocol === 'https:' || protocol === 'http:' || href.startsWith(base);
}
