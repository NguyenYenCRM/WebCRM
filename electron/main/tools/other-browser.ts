import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { win32 } from 'node:path';
import { promisify } from 'node:util';
import { shell } from 'electron';
import { SyncError } from '../../../shared/sync/supabase';
import { isDefaultBrowser } from './default-browser';
import { findBrowsers } from './import-browsers';

/** Tên trùng với tên trong import-browsers để xếp được theo lần dùng gần nhất. */
const BROWSERS: { name: string; win: string; mac: string; linux: string[] }[] = [
  { name: 'Google Chrome', win: 'Google/Chrome/Application/chrome.exe', mac: 'Google Chrome', linux: ['google-chrome'] },
  { name: 'Microsoft Edge', win: 'Microsoft/Edge/Application/msedge.exe', mac: 'Microsoft Edge', linux: ['microsoft-edge'] },
  { name: 'Cốc Cốc', win: 'CocCoc/Browser/Application/browser.exe', mac: 'CocCoc', linux: [] },
  { name: 'Brave', win: 'BraveSoftware/Brave-Browser/Application/brave.exe', mac: 'Brave Browser', linux: ['brave-browser'] },
  { name: 'Firefox', win: 'Mozilla Firefox/firefox.exe', mac: 'Firefox', linux: ['firefox'] },
  { name: 'Chromium', win: 'Chromium/Application/chrome.exe', mac: 'Chromium', linux: ['chromium', 'chromium-browser'] },
  { name: 'Safari', win: '', mac: 'Safari', linux: [] }
];

export interface Command {
  program: string;
  args: string[];
}

/** Các lệnh mở trình duyệt khác, trình duyệt dùng gần nhất đứng trước. */
export function otherBrowsers(recent: readonly string[], platform: NodeJS.Platform = process.platform, env = process.env): Command[] {
  const rank = (name: string): number => (recent.includes(name) ? recent.indexOf(name) : recent.length);
  const places = ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].flatMap((k) => env[k] ?? []);
  return [...BROWSERS].sort((a, b) => rank(a.name) - rank(b.name)).flatMap(({ win, mac, linux }) => {
    if (platform === 'darwin') return [{ program: '/usr/bin/open', args: ['-a', mac] }];
    if (platform === 'win32') return win ? places.map((place) => ({ program: win32.join(place, win), args: [] })) : [];
    return linux.map((program) => ({ program, args: [] }));
  });
}

async function launch({ program, args }: Command, url: string): Promise<void> {
  // "open" của macOS báo lỗi bằng mã thoát khi máy không có ứng dụng đó.
  if (program === '/usr/bin/open') return void (await promisify(execFile)(program, [...args, url]));
  if (process.platform === 'win32' && !existsSync(program)) throw new Error('Không có trên máy.');
  await new Promise<void>((done, fail) => {
    const child = spawn(program, [...args, url], { detached: true, stdio: 'ignore' });
    child.once('error', fail).once('spawn', done);
    child.unref();
  });
}

export async function openWithFirst(commands: readonly Command[], url: string): Promise<void> {
  for (const command of commands) {
    try {
      return await launch(command, url);
    } catch {
      // Máy không có trình duyệt này, thử cái kế tiếp.
    }
  }
  throw new SyncError('Google và Microsoft không cho đăng nhập bên trong WebCRM, mà máy chưa có trình duyệt nào khác. Hãy đăng nhập bằng email.', 'input');
}

/** Mở trang ở ngoài WebCRM, kể cả khi WebCRM đang là trình duyệt mặc định của máy. */
export async function openOutside(url: string): Promise<void> {
  if (!(await isDefaultBrowser())) return shell.openExternal(url);
  const recent = findBrowsers().sort((a, b) => b.usedAt - a.usedAt).map((b) => b.id.split('/')[0] ?? '');
  await openWithFirst(otherBrowsers([...new Set(recent)]), url);
}
