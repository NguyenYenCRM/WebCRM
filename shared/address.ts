import { parse } from 'tldts';

export type ResolvedInput =
  | { kind: 'url'; url: string; /** true khi https:// do WebCRM tự thêm */ upgraded: boolean }
  | { kind: 'search'; query: string };

const LOCAL_SUFFIXES = ['localhost', 'local', 'test', 'internal', 'lan', 'home.arpa'];
const TYPED_SCHEMES = new Set(['http:', 'https:', 'file:']);

function tryUrl(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

function isIPv4(host: string): boolean {
  const parts = host.split('.');
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

/**
 * Quyết định nội dung gõ vào thanh địa chỉ là địa chỉ hay từ khóa.
 * Tên miền được đối chiếu với danh sách đuôi tên miền công khai, nên "node.js"
 * là từ khóa còn "vatican.va" là địa chỉ.
 */
export function resolveInput(raw: string): ResolvedInput | null {
  const text = raw.trim();
  if (!text) return null;
  if (text.startsWith('?')) {
    const query = text.slice(1).trim();
    return query ? { kind: 'search', query } : null;
  }
  const search: ResolvedInput = { kind: 'search', query: text };

  if (text.toLowerCase() === 'about:blank') return { kind: 'url', url: 'about:blank', upgraded: false };

  const scheme = /^([a-z][a-z0-9+.-]*:)\/\//i.exec(text)?.[1]?.toLowerCase();
  if (scheme) {
    const url = tryUrl(text);
    if (!url || !TYPED_SCHEMES.has(scheme) || /\s/.test(text.split(/[/?#]/)[2] ?? '')) return search;
    return { kind: 'url', url: url.href, upgraded: false };
  }

  const authority = text.split(/[/?#]/, 1)[0] ?? '';
  const hasPath = text.length > authority.length && text[authority.length] === '/';
  if (!authority || /[\s@\\]/.test(authority)) return search;

  const match = /^(\[[0-9a-f:.]+\]|[^:]+)(?::(\d{1,5}))?$/i.exec(authority);
  if (!match) return search;
  const host = match[1]!.toLowerCase();
  const port = match[2];
  if (port && Number(port) > 65535) return search;

  const as = (protocol: 'http' | 'https'): ResolvedInput => {
    const url = tryUrl(`${protocol}://${text}`);
    return url ? { kind: 'url', url: url.href, upgraded: protocol === 'https' } : search;
  };

  if (host.startsWith('[') || isIPv4(host)) return as('http');
  if (/^[\d.,]+$/.test(host)) return search;
  if (LOCAL_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`))) {
    return host === 'localhost' || host.includes('.') ? as('http') : search;
  }

  const name = host.endsWith('.') ? host.slice(0, -1) : host;
  if (!/^[\p{L}\p{N}\p{M}_-]+(\.[\p{L}\p{N}\p{M}_-]+)*$/u.test(name)) return search;
  if (name.includes('.')) {
    const info = parse(name);
    if (info.isIcann && info.domain) return as('https');
  }
  // Tên máy nội bộ: chỉ coi là địa chỉ khi có cổng hoặc đường dẫn.
  return port || (hasPath && !/\s/.test(text)) ? as('http') : search;
}

export function buildSearchUrl(template: string, query: string): string {
  return template.replaceAll('%s', () => encodeURIComponent(query));
}

/** Mẫu công cụ tìm kiếm hợp lệ: http(s) và có %s nằm sau tên miền. */
export function isValidSearchTemplate(template: string): boolean {
  const url = tryUrl(template.replaceAll('%s', 'webcrm'));
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return false;
  const afterHost = template.replace(/^https?:\/\/[^/?#]*/i, '');
  return afterHost.includes('%s') && !(/^https?:\/\/[^/?#]*%s/i.test(template));
}
