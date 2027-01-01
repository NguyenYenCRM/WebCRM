import { app } from 'electron';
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
  files: string[];
  /** Email đang đăng nhập trong hồ sơ trình duyệt đó. */
  emails: string[];
  photos: { email: string; file: string }[];
  /** Hồ sơ được dùng gần nhất trong trình duyệt đó. */
  current: boolean;
  /** Lần dùng gần nhất, mili giây. */
  usedAt: number;
}
/** Hồ sơ WebCRM đã tự lấy dấu trang, kèm các email của trình duyệt đã lấy. */
const FILLED = 'bookmarks.filledFor';
/** Chrome và Edge bản mới giữ dấu trang của tài khoản ở một file riêng. */
const FILES = ['Bookmarks', 'AccountBookmarks'];

/** Nơi chứa dữ liệu trình duyệt khác; bài thử đặt biến này để không đụng tới dữ liệu thật. */
const TEST_BASE = 'WEBCRM_BROWSER_DATA';

function baseDirectory(): string {
  const test = process.env[TEST_BASE];
  if (test) return test;
  if (process.platform === 'win32') return process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData/Local');
  return join(homedir(), process.platform === 'darwin' ? 'Library/Application Support' : '.config');
}

function readJson(file: string): unknown {
  if (statSync(file).size > MAX_BYTES) throw new Error('File dấu trang quá lớn.');
  return JSON.parse(readFileSync(file, 'utf8'));
}

interface ProfileEntry {
  /** Tên người dùng đặt, ví dụ "Cá nhân". */
  name?: unknown;
  user_name?: unknown;
  gaia_picture_file_name?: unknown;
}
function profileState(root: string): { entries: Record<string, ProfileEntry>; last: unknown } {
  try {
    const { profile } = readJson(join(root, 'Local State')) as { profile?: { info_cache?: Record<string, ProfileEntry>; last_used?: unknown } };
    return { entries: profile?.info_cache ?? {}, last: profile?.last_used };
  } catch {
    return { entries: {}, last: null };
  }
}

interface Account {
  email: string;
  /** Mã tài khoản, cũng là tên file ảnh của nó. */
  gaia: string;
}
function signedInAccounts(folder: string, entry: ProfileEntry | undefined): Account[] {
  let accounts: unknown;
  try {
    accounts = (readJson(join(folder, 'Preferences')) as { account_info?: unknown }).account_info;
  } catch {
    // Chưa có file này thì chỉ còn tên ghi ở Local State.
  }
  const listed = (Array.isArray(accounts) ? accounts : []) as ({ email?: unknown; gaia?: unknown } | null)[];
  return [{ email: entry?.user_name, gaia: '' }, ...listed].flatMap((a) =>
    typeof a?.email === 'string' && a.email.includes('@') ? [{ email: a.email.toLowerCase(), gaia: typeof a.gaia === 'string' && /^[\w-]+$/.test(a.gaia) ? a.gaia : '' }] : []);
}

/** Ảnh tài khoản: mỗi tài khoản một file ở "Accounts", còn tài khoản chính có thêm một file trong hồ sơ ("Google Profile Picture.png", "Edge Profile Picture.png"). */
function accountPhotos(root: string, folder: string, entry: ProfileEntry | undefined, accounts: Account[]): { email: string; file: string }[] {
  const own = accounts.flatMap(({ email, gaia }) => (gaia ? [{ email, file: join(root, 'Accounts', 'Avatar Images', gaia) }] : []));
  const emails = new Set(accounts.map((a) => a.email));
  const main = typeof entry?.user_name === 'string' && entry.user_name ? entry.user_name.toLowerCase() : emails.size === 1 ? accounts[0]!.email : null;
  const names = readdirSync(folder).filter((n) => n === entry?.gaia_picture_file_name || /^[\w ]*Profile Picture\.png$/.test(n));
  return [...own, ...(main ? names.map((n) => ({ email: main, file: join(folder, n) })) : [])].filter(({ file }) => existsSync(file));
}

function lastUsed(folder: string): number {
  return Math.max(0, ...['Preferences', ...FILES].map((f) => statSync(join(folder, f), { throwIfNoEntry: false })?.mtimeMs ?? 0));
}

export function findBrowsers(base = baseDirectory(), platform = process.platform): Found[] {
  return BROWSERS.flatMap(({ name, win, mac, linux }) => {
    const folder = platform === 'win32' ? win : platform === 'darwin' ? mac : linux;
    const root = join(base, folder);
    if (!folder || !existsSync(root)) return [];
    try {
      const { entries, last } = profileState(root);
      const profiles = readdirSync(root).filter((p) => (p === 'Default' || /^Profile \d+$/.test(p)) && FILES.some((f) => existsSync(join(root, p, f))));
      const current = profiles.find((p) => p === last) ?? profiles[0];
      return profiles.map((p) => {
        const folder = join(root, p);
        const label = entries[p]?.name;
        const accounts = signedInAccounts(folder, entries[p]);
        return {
          id: `${name}/${p}`, label: profiles.length > 1 ? `${name} (${typeof label === 'string' && label ? label : p})` : name,
          files: FILES.map((f) => join(folder, f)).filter((f) => existsSync(f)), emails: [...new Set(accounts.map((a) => a.email))],
          photos: accountPhotos(root, folder, entries[p], accounts),
          current: p === current, usedAt: lastUsed(folder)
        };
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

function importFiles(store: ProfileStore, { files }: Found): ImportResult {
  const total: ImportResult = { bookmarks: 0, folders: 0, duplicates: 0, unsupported: 0 };
  for (const file of files) {
    const result = store.importBookmarks(chromeBookmarksToHtml(readJson(file)));
    for (const key of Object.keys(total) as (keyof ImportResult)[]) total[key] += result[key];
  }
  return total;
}

export function importFromBrowser(store: ProfileStore, id: string): ImportResult {
  const found = findBrowsers().find((b) => b.id === id);
  if (!found) throw new Error('Không còn thấy trình duyệt này trên máy.');
  return importFiles(store, found);
}

/** Lấy từ từng nơi; một nơi hỏng không cản nơi khác. Trả về tên những nơi thật sự có trang mới. */
function importAll(store: ProfileStore, sources: Found[]): string[] {
  return sources.flatMap((found) => {
    try {
      return importFiles(store, found).bookmarks > 0 ? [found.label] : [];
    } catch (error) {
      console.error(`[webcrm] Không đọc được dấu trang của ${found.label}:`, error instanceof Error ? error.message : '');
      return [];
    }
  });
}

/** Lấy dấu trang, một lần cho mỗi hồ sơ, từ những trình duyệt đang đăng nhập đúng email này. Trình duyệt của email khác không bao giờ bị lấy. */
export function importForEmail(store: ProfileStore, email: string): string[] {
  // Đã lấy rồi thì những trang đang thiếu là do người dùng tự xóa.
  if (store.settings.get<unknown>(FILLED, null) !== null) return [];
  const wanted = email.toLowerCase();
  const from = importAll(store, findBrowsers().filter((b) => b.emails.includes(wanted)));
  if (from.length) store.settings.set(FILLED, [wanted]);
  return from;
}

/**
 * Người dùng mở WebCRM mà chưa có dấu trang nào: tự lấy từ trình duyệt họ đang dùng, đúng một lần.
 * Chỉ khi máy có một hồ sơ chưa gắn tài khoản. Các trình duyệt có email khác nhau thì chỉ lấy theo email dùng gần nhất,
 * để dấu trang của hai người dùng chung máy không lẫn vào nhau.
 */
export function autoFill(store: ProfileStore, profileCount: number): string[] {
  // Thư mục dữ liệu riêng là chạy thử hoặc dùng tách biệt: không lấy gì từ máy.
  if (app.commandLine.hasSwitch('user-data-dir') && !process.env[TEST_BASE]) return [];
  if (profileCount !== 1 || store.settings.get<unknown>(FILLED, null) !== null) return [];
  if (store.sync.account() !== null || store.bookmarks.count() > 0) return [];
  const sources = choosePrimary(findBrowsers());
  const from = importAll(store, sources);
  // Chưa lấy được gì thì lần mở sau thử lại, vì người dùng có thể cài trình duyệt kia sau.
  if (from.length) store.settings.set(FILLED, sources.flatMap((b) => b.emails));
  return from;
}

/** Hồ sơ đang dùng của mỗi trình duyệt, trừ những trình duyệt đăng nhập email khác với email dùng gần nhất. */
export function choosePrimary(found: Found[]): Found[] {
  const current = found.filter((b) => b.current).sort((a, b) => b.usedAt - a.usedAt);
  const emails = current.find((b) => b.emails.length)?.emails ?? [];
  return current.filter((b) => !b.emails.length || b.emails.some((e) => emails.includes(e)));
}

/** Dấu trang đang có trên máy được tự lấy từ trình duyệt của đúng email này, nên không cần hỏi là của ai. */
export function filledFor(store: ProfileStore, email: string): boolean {
  const emails = store.settings.get<unknown>(FILLED, null);
  return Array.isArray(emails) && emails.includes(email.toLowerCase());
}
