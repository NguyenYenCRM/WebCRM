import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ImportSource } from '../../../shared/tools';
import { encodeEntities, type ImportResult } from '../../database/bookmark-html';
import type { ProfileStore } from '../../database';

const BROWSERS: { name: string; win: string; mac: string; linux: string }[] = [
  { name: 'Cốc Cốc', win: 'CocCoc/Browser/User Data', mac: 'CocCoc/Browser', linux: '' },
  { name: 'Google Chrome', win: 'Google/Chrome/User Data', mac: 'Google/Chrome', linux: 'google-chrome' },
  { name: 'Microsoft Edge', win: 'Microsoft/Edge/User Data', mac: 'Microsoft Edge', linux: 'microsoft-edge' },
  { name: 'Brave', win: 'BraveSoftware/Brave-Browser/User Data', mac: 'BraveSoftware/Brave-Browser', linux: 'BraveSoftware/Brave-Browser' },
  { name: 'Chromium', win: 'Chromium/User Data', mac: 'Chromium', linux: 'chromium' }
];
const MAX_BYTES = 50_000_000;
const MAX_DEPTH = 90;
/** Chrome đếm micro giây từ năm 1601. */
const EPOCH_GAP_SECONDS = 11_644_473_600;

interface Found extends ImportSource {
  file: string;
}

function baseDirectory(): string {
  if (process.platform === 'win32') return process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData/Local');
  return join(homedir(), process.platform === 'darwin' ? 'Library/Application Support' : '.config');
}

function readJson(file: string): unknown {
  if (statSync(file).size > MAX_BYTES) throw new Error('File dấu trang quá lớn.');
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Tên hồ sơ người dùng đặt trong trình duyệt kia, ví dụ "Cá nhân". */
function profileNames(root: string): Record<string, { name?: unknown }> {
  try {
    return (readJson(join(root, 'Local State')) as { profile?: { info_cache?: Record<string, { name?: unknown }> } }).profile?.info_cache ?? {};
  } catch {
    return {};
  }
}

export function findBrowsers(base = baseDirectory(), platform = process.platform): Found[] {
  return BROWSERS.flatMap(({ name, win, mac, linux }) => {
    const folder = platform === 'win32' ? win : platform === 'darwin' ? mac : linux;
    const root = join(base, folder);
    if (!folder || !existsSync(root)) return [];
    try {
      const names = profileNames(root);
      const profiles = readdirSync(root).filter((p) => (p === 'Default' || /^Profile \d+$/.test(p)) && existsSync(join(root, p, 'Bookmarks')));
      return profiles.map((p) => {
        const label = names[p]?.name;
        return { id: `${name}/${p}`, label: profiles.length > 1 ? `${name} (${typeof label === 'string' && label ? label : p})` : name, file: join(root, p, 'Bookmarks') };
      });
    } catch {
      return []; // macOS có thể không cho đọc thư mục của ứng dụng khác.
    }
  });
}

/** Đổi file dấu trang của Chrome sang dạng HTML mà phần nhập có sẵn đã hiểu. */
export function chromeBookmarksToHtml(json: unknown): string {
  const lines = ['<DL><p>'];
  const write = (node: unknown, depth: number, toolbar = false): void => {
    if (typeof node !== 'object' || node === null || depth > MAX_DEPTH) return;
    const { type, name, url, children, date_added: added } = node as Record<string, unknown>;
    const seconds = Math.floor(Number(added) / 1e6) - EPOCH_GAP_SECONDS;
    const date = seconds > 0 ? ` ADD_DATE="${seconds}"` : '';
    const title = encodeEntities(typeof name === 'string' ? name : '');
    if (type === 'url' && typeof url === 'string') lines.push(`<DT><A HREF="${encodeEntities(url)}"${date}>${title}</A>`);
    if (type !== 'folder' || !Array.isArray(children)) return;
    lines.push(`<DT><H3${date}${toolbar ? ' PERSONAL_TOOLBAR_FOLDER="true"' : ''}>${title}</H3>`, '<DL><p>');
    for (const child of children) write(child, depth + 1);
    lines.push('</DL><p>');
  };
  const roots = (json as { roots?: Record<string, { children?: unknown }> } | null)?.roots;
  if (!roots) throw new Error('Không đọc được file dấu trang của trình duyệt kia.');
  write(roots['bookmark_bar'], 0, true);
  for (const key of ['other', 'synced']) {
    const children = roots[key]?.children;
    if (Array.isArray(children)) for (const child of children) write(child, 0);
  }
  lines.push('</DL><p>');
  return lines.join('\n');
}

export function importFromBrowser(store: ProfileStore, id: string): ImportResult {
  const found = findBrowsers().find((b) => b.id === id);
  if (!found) throw new Error('Không còn thấy trình duyệt này trên máy.');
  return store.importBookmarks(chromeBookmarksToHtml(readJson(found.file)));
}
