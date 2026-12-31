/** Dữ liệu của bản điện thoại và các phép xử lý thuần, không đụng tới giao diện hay phần chạy trên máy. */
import { parseBookmarkHtml } from '../../../electron/database/bookmark-html';
import { normalizeForSearch, searchTextFor } from '../../../electron/database/search-text';
import { isValidSearchTemplate } from '../../../shared/address';
import { parseSites, type SafetyCategory } from '../../../shared/safety';
import type { DownloadItem, PageError } from './native';

export interface Tab {
  id: string;
  /** Rỗng: đang ở trang tab mới. */
  url: string;
  title: string;
  private: boolean;
  desktop: boolean;
  /** Tab đã mở ra tab này, để đóng xong thì quay về. */
  opener: string | null;
  loading: boolean;
  progress: number;
  back: boolean;
  forward: boolean;
  error: PageError | null;
  /** Đã có khung web trên máy. Tab khôi phục từ lần trước chỉ được nạp khi chọn tới. */
  live: boolean;
}
export interface SavedTab { id: string; url: string; title: string; desktop: boolean }
export interface Bookmark { id: string; title: string; url: string; folder: string }
export interface Shortcut { id: string; title: string; url: string }
export interface Engine { id: string; name: string; search: string; suggest: string | null }
export interface HistoryEntry { url: string; title: string; time: number }
export interface Settings {
  theme: 'auto' | 'light' | 'dark';
  accent: Accent;
  engine: string;
  restoreTabs: boolean;
  news: boolean;
  suggestions: boolean;
  checkUpdates: boolean;
  zoom: number;
  blockDanger: boolean;
  blockAdult: boolean;
  blockGambling: boolean;
  /** Các trang luôn được mở. */
  allowed: string[];
}
export type Accent = (typeof ACCENTS)[number][0];
export interface Saved {
  settings: Settings;
  engines: Engine[];
  tabs: SavedTab[];
  active: string | null;
  closed: SavedTab[];
  bookmarks: Bookmark[];
  shortcuts: Shortcut[];
  downloads: DownloadItem[];
}

export const ACCENTS = [['blue', 'Xanh dương'], ['teal', 'Xanh ngọc'], ['green', 'Xanh lá'], ['violet', 'Tím'], ['rose', 'Hồng'], ['amber', 'Vàng cam']] as const;
export const ZOOMS = [75, 90, 100, 110, 125, 150, 175, 200];
export const MAX_HISTORY = 5000;
export const MAX_CLOSED = 25;

export const BUILTIN_ENGINES: readonly Engine[] = [
  { id: 'google', name: 'Google', search: 'https://www.google.com/search?q=%s', suggest: 'https://suggestqueries.google.com/complete/search?client=firefox&q=%s' },
  { id: 'bing', name: 'Bing', search: 'https://www.bing.com/search?q=%s', suggest: 'https://api.bing.com/osjson.aspx?query=%s' },
  { id: 'duckduckgo', name: 'DuckDuckGo', search: 'https://duckduckgo.com/?q=%s', suggest: 'https://duckduckgo.com/ac/?q=%s&type=list' },
  { id: 'yahoo', name: 'Yahoo', search: 'https://search.yahoo.com/search?p=%s', suggest: 'https://ff.search.yahoo.com/gossip?output=fxjson&command=%s' }
];
export const DEFAULT_SETTINGS: Settings = { theme: 'auto', accent: 'blue', engine: 'google', restoreTabs: true, news: true, suggestions: true, checkUpdates: true, zoom: 100, blockDanger: true, blockAdult: true, blockGambling: true, allowed: [] };

export const newId = (): string => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
/** Loại trang bị chặn, đọc từ mã lỗi mà phần chạy trên máy gửi lên. */
export const blockedAs = (error: PageError | null): SafetyCategory | null => (error?.code.startsWith('BLOCKED_') ? error.code.slice(8) as SafetyCategory : null);
export const isWeb = (url: string): boolean => /^https?:\/\//i.test(url);

export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/* ---- Đọc dữ liệu đã lưu. File có thể thiếu, cũ hoặc hỏng, nên trường nào sai thì dùng giá trị mặc định. ---- */
type Raw = Record<string, unknown>;
const asObject = (value: unknown): Raw => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Raw : {});
const text = (value: unknown, max = 4000): string => (typeof value === 'string' ? value.slice(0, max) : '');
const list = <T>(value: unknown, read: (item: Raw) => T | null): T[] =>
  Array.isArray(value) ? value.map((x) => read(asObject(x))).filter((x): x is T => x !== null) : [];
function parse(json: string | null): unknown {
  try {
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
}

const readLink = (o: Raw): Shortcut | null => (isWeb(text(o['url'])) ? { id: text(o['id']) || newId(), title: text(o['title'], 300) || hostOf(text(o['url'])), url: text(o['url']) } : null);
const readTab = (o: Raw): SavedTab | null => {
  const url = text(o['url'], 20_000);
  return text(o['id']) && (url === '' || isWeb(url)) ? { id: text(o['id']), url, title: text(o['title'], 300), desktop: o['desktop'] === true } : null;
};

export function readEngine(name: string, search: string): Engine | null {
  return name.trim() && isValidSearchTemplate(search.trim()) ? { id: newId(), name: name.trim().slice(0, 60), search: search.trim(), suggest: null } : null;
}

export function readSaved(json: string | null): Saved {
  const raw = asObject(parse(json));
  const s = asObject(raw['settings']);
  const engines = list(raw['engines'], (o) => {
    const engine = readEngine(text(o['name']), text(o['search']));
    return engine && { ...engine, id: text(o['id']) || engine.id };
  });
  const flag = (key: 'restoreTabs' | 'news' | 'suggestions' | 'checkUpdates' | 'blockDanger' | 'blockAdult' | 'blockGambling'): boolean => (typeof s[key] === 'boolean' ? s[key] as boolean : DEFAULT_SETTINGS[key]);
  const settings: Settings = {
    theme: s['theme'] === 'light' || s['theme'] === 'dark' ? s['theme'] : 'auto',
    accent: ACCENTS.find(([id]) => id === s['accent'])?.[0] ?? 'blue',
    engine: [...BUILTIN_ENGINES, ...engines].find((e) => e.id === s['engine'])?.id ?? 'google',
    restoreTabs: flag('restoreTabs'), news: flag('news'), suggestions: flag('suggestions'), checkUpdates: flag('checkUpdates'),
    zoom: ZOOMS.includes(s['zoom'] as number) ? s['zoom'] as number : 100,
    blockDanger: flag('blockDanger'), blockAdult: flag('blockAdult'), blockGambling: flag('blockGambling'),
    allowed: Array.isArray(s['allowed']) ? parseSites(s['allowed'].filter((x) => typeof x === 'string').join('\n')) : []
  };
  return {
    settings, engines,
    tabs: list(raw['tabs'], readTab),
    active: text(raw['active']) || null,
    closed: list(raw['closed'], readTab).slice(0, MAX_CLOSED),
    bookmarks: list(raw['bookmarks'], (o) => { const link = readLink(o); return link && { ...link, folder: text(o['folder'], 200) }; }),
    shortcuts: list(raw['shortcuts'], readLink),
    downloads: list(raw['downloads'], (o): DownloadItem | null => (text(o['id']) ? {
      id: text(o['id']), name: text(o['name'], 300) || 'File', time: Number(o['time']) || 0, received: Number(o['received']) || 0, total: Number(o['total']) || 0,
      status: o['status'] === 'done' ? 'done' : o['status'] === 'running' ? 'running' : 'failed'
    } : null)).slice(0, 200)
  };
}

export const readHistory = (json: string | null): HistoryEntry[] =>
  list(parse(json), (o) => (isWeb(text(o['url'])) && typeof o['time'] === 'number' ? { url: text(o['url']), title: text(o['title'], 300), time: o['time'] } : null)).slice(0, MAX_HISTORY);

/* ---- Lịch sử, mới nhất trước ---- */

/** Trang vừa xem lại trong vòng nửa giờ thì chỉ đổi giờ, không thêm dòng mới. */
export function addVisit(history: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const recent = history.findIndex((h) => h.url === entry.url && entry.time - h.time < 30 * 60_000);
  const rest = recent >= 0 ? history.filter((_, i) => i !== recent) : history;
  return [entry, ...rest].slice(0, MAX_HISTORY);
}

/** Tên trang thường tới sau địa chỉ, nên sửa lại dòng vừa ghi. */
export function renameVisit(history: HistoryEntry[], url: string, title: string): HistoryEntry[] {
  const at = history.findIndex((h) => h.url === url);
  if (at < 0 || !title || history[at]!.title === title) return history;
  return history.map((h, i) => (i === at ? { ...h, title } : h));
}

export function search<T extends { title: string; url: string }>(items: readonly T[], query: string, limit = Infinity): T[] {
  const words = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  const found: T[] = [];
  for (const item of items) {
    const haystack = searchTextFor(item.title, item.url);
    if (words.every((w) => haystack.includes(w))) found.push(item);
    if (found.length >= limit) break;
  }
  return found;
}

export function dayTitle(time: number, now: number): string {
  const start = (t: number): number => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((start(now) - start(time)) / 86_400_000);
  if (days === 0) return 'Hôm nay';
  if (days === 1) return 'Hôm qua';
  return new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' }).format(time);
}

/** Website hay vào nhất, dùng cho trang tab mới. */
export function topSites(history: readonly HistoryEntry[], skip: ReadonlySet<string>, limit: number): HistoryEntry[] {
  const sites = new Map<string, { entry: HistoryEntry; count: number }>();
  for (const entry of history) {
    const host = hostOf(entry.url);
    if (skip.has(host)) continue;
    const site = sites.get(host);
    if (site) site.count++;
    else sites.set(host, { entry: { url: new URL(entry.url).origin + '/', title: host, time: entry.time }, count: 1 });
  }
  return [...sites.values()].sort((a, b) => b.count - a.count || b.entry.time - a.entry.time).slice(0, limit).map((s) => s.entry);
}

/* ---- Nhập và xuất dấu trang, cùng định dạng HTML với bản máy tính và các trình duyệt khác ---- */
type Node = ReturnType<typeof parseBookmarkHtml>[number];

/** Điện thoại chỉ có một cấp thư mục: thư mục lồng nhau được ghi thành "Cha / Con". */
export function importBookmarks(html: string, existing: readonly Bookmark[]): Bookmark[] {
  const seen = new Set(existing.map((b) => `${b.folder}\n${b.url}`));
  const added: Bookmark[] = [];
  const walk = (nodes: Node[], folder: string): void => {
    for (const node of nodes) {
      if (node.type === 'folder') {
        walk(node.children, node.isToolbar ? folder : [folder, node.title || 'Thư mục không tên'].filter(Boolean).join(' / ').slice(0, 200));
        continue;
      }
      if (!isWeb(node.url) || !isParsable(node.url)) continue;
      const url = new URL(node.url).href;
      const key = `${folder}\n${url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      added.push({ id: newId() + added.length, url, title: (node.title || hostOf(url)).slice(0, 300), folder });
    }
  };
  walk(parseBookmarkHtml(html), '');
  return [...existing, ...added];
}
function isParsable(url: string): boolean {
  try {
    return Boolean(new URL(url));
  } catch {
    return false;
  }
}

const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function exportBookmarks(bookmarks: readonly Bookmark[]): string {
  const links = (folder: string, indent: string): string[] => bookmarks.filter((b) => b.folder === folder).map((b) => `${indent}<DT><A HREF="${escape(b.url)}">${escape(b.title)}</A>`);
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>', '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">', '<TITLE>Bookmarks</TITLE>', '<H1>Bookmarks</H1>', '<DL><p>',
    ...foldersOf(bookmarks).flatMap((folder) => [`    <DT><H3>${escape(folder)}</H3>`, '    <DL><p>', ...links(folder, '        '), '    </DL><p>']),
    ...links('', '    '), '</DL><p>', ''
  ].join('\n');
}
export const foldersOf = (bookmarks: readonly Bookmark[]): string[] => [...new Set(bookmarks.map((b) => b.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));

export function formatSize(bytes: number): string {
  if (bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toLocaleString('vi-VN', { maximumFractionDigits: i < 2 ? 0 : 1 })} ${units[i]}`;
}
