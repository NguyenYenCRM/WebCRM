import { buildSearchUrl, resolveInput } from '../../shared/address';
import type { ProfileDataPort } from './data-port';
import { NEW_TAB_URL, SETTINGS_URL } from './internal-pages';

export interface Target {
  url: string;
  upgraded: boolean;
}

export function resolveTarget(input: string, data: ProfileDataPort): Target | null {
  // Trang nội bộ chỉ mở được khi chính người dùng gõ địa chỉ.
  const internal = /^webcrm:\/\/(newtab|settings)\/?$/i.exec(input.trim())?.[1]?.toLowerCase();
  if (internal) return { url: internal === 'settings' ? SETTINGS_URL : NEW_TAB_URL, upgraded: false };
  const resolved = resolveInput(input);
  if (!resolved) return null;
  if (resolved.kind === 'url') return { url: resolved.url, upgraded: resolved.upgraded };
  const { engines, defaultId } = data.listEngines();
  const engine = engines.find((e) => e.id === defaultId) ?? engines[0];
  return engine ? { url: buildSearchUrl(engine.searchUrl, resolved.query), upgraded: false } : null;
}

export function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

function protocolOf(url: string): string {
  try {
    return new URL(url).protocol;
  } catch {
    return '';
  }
}

export type NavigationDecision = 'allow' | 'block';

/** Chính sách cho điều hướng do TRANG WEB khởi xướng (không áp dụng cho thanh địa chỉ). */
export function decideNavigation(from: string, to: string, isMainFrame: boolean): NavigationDecision {
  const target = protocolOf(to);
  if (target === 'http:' || target === 'https:' || target === 'blob:') return 'allow';
  if (target === 'about:') return 'allow';
  // Tiện ích được đi giữa các trang của chính nó và nhúng khung của nó vào website; Chromium tự kiểm tra trang nào được nhúng.
  if (target === 'chrome-extension:') return !isMainFrame || from.startsWith(to.split('/', 3).join('/') + '/') ? 'allow' : 'block';
  // Khung con dùng data: là hợp lệ; Chromium tự chặn data: ở khung chính.
  if (target === 'data:') return isMainFrame ? 'block' : 'allow';
  if (target === 'file:' && from.startsWith('file:')) return 'allow';
  return 'block';
}

/** Lỗi kết nối mà việc thử lại bằng http:// có ý nghĩa. Không gồm lỗi chứng chỉ. */
const HTTP_FALLBACK_CODES = new Set([-7, -100, -101, -102, -104, -107, -109, -113, -118, -324]);

export function httpFallback(url: string, code: number): string | null {
  return HTTP_FALLBACK_CODES.has(code) && url.startsWith('https://') ? `http://${url.slice(8)}` : null;
}
