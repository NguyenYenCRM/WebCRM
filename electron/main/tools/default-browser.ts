import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { app, shell } from 'electron';

const run = promisify(execFile);
const DESKTOP_FILE = 'webcrm.desktop';

export async function isDefaultBrowser(): Promise<boolean | null> {
  // Chạy từ mã nguồn thì hệ điều hành chỉ thấy Electron.
  if (!app.isPackaged) return null;
  if (process.platform !== 'linux') return /^webcrm/i.test(app.getApplicationNameForProtocol('https://'));
  return run('xdg-settings', ['get', 'default-web-browser']).then(({ stdout }) => stdout.trim() === DESKTOP_FILE, () => null);
}

export async function makeDefaultBrowser(): Promise<void> {
  if (!app.isPackaged) throw new Error('Chỉ đặt được khi WebCRM đã cài vào máy.');
  if (process.platform === 'linux') {
    await run('xdg-settings', ['set', 'default-web-browser', DESKTOP_FILE]).catch(() => {
      throw new Error('Ubuntu chưa nhận. Hãy vào Cài đặt của máy, mục Ứng dụng mặc định, rồi chọn WebCRM.');
    });
  } else if (process.platform === 'win32') {
    // Windows chỉ cho chính người dùng chọn trong Cài đặt; bộ cài đã ghi tên WebCRM vào danh sách đó.
    await shell.openExternal('ms-settings:defaultapps?registeredAppUser=WebCRM');
  } else {
    for (const scheme of ['http', 'https']) app.setAsDefaultProtocolClient(scheme);
  }
}

/** Địa chỉ web mà ứng dụng khác nhờ mở, nằm trong tham số dòng lệnh. */
export function urlFromArguments(argv: readonly string[]): string | null {
  return argv.slice(1).find((a) => /^https?:\/\//i.test(a) && URL.canParse(a)) ?? null;
}
