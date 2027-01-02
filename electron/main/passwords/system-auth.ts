/**
 * Nhờ hệ điều hành hỏi mật khẩu đăng nhập máy (hoặc vân tay, khuôn mặt, mã PIN mà người dùng đã bật).
 * WebCRM không thấy mật khẩu đó. Mọi trường hợp không chắc chắn đều tính là chưa qua.
 */
import childProcess from 'node:child_process';
import { join } from 'node:path';
import { app, type BaseWindow } from 'electron';

export type AuthResult = 'ok' | 'cancelled' | 'no-password' | 'unavailable';
export type AuthPurpose = 'view' | 'copy' | 'edit' | 'export';

const ACTION = 'com.webcrm.browser.mo-khoa-mat-khau';
/** Bỏ đi mà để nguyên hộp thoại thì nó tự đóng. */
const WAIT_MS = 3 * 60_000;
// Trên Mac, câu này đứng sau "WebCRM đang cố gắng".
const MAC: Record<AuthPurpose, string> = { view: 'hiện mật khẩu đã lưu', copy: 'chép mật khẩu đã lưu', edit: 'sửa mật khẩu đã lưu', export: 'xuất mọi mật khẩu đã lưu ra file' };
const WINDOWS: Record<AuthPurpose, string> = {
  view: 'Nhập mật khẩu đăng nhập Windows để xem mật khẩu đã lưu.', copy: 'Nhập mật khẩu đăng nhập Windows để chép mật khẩu đã lưu.',
  edit: 'Nhập mật khẩu đăng nhập Windows để sửa mật khẩu đã lưu.', export: 'Nhập mật khẩu đăng nhập Windows để xuất mọi mật khẩu đã lưu.'
};

interface Finished { code: number | null; output: string }

// Gọi qua đối tượng childProcess để bài thử thay được hộp thoại của hệ điều hành; bản cài khóa cổng gỡ lỗi nên không ai thay được.
function run(command: string, args: string[]): Promise<Finished> {
  return new Promise((done) => {
    childProcess.execFile(command, args, { timeout: WAIT_MS, windowsHide: false }, (error, stdout, stderr) => {
      // Hết giờ chờ thì coi như người dùng thôi.
      const code = !error ? 0 : error.killed ? 1 : typeof error.code === 'number' ? error.code : null;
      if (code !== 0) console.warn(`[webcrm] Hỏi mật khẩu máy: mã ${code}. ${stderr || error?.message}`);
      done({ code, output: stdout });
    });
  });
}

const HELPER: Record<number, AuthResult> = { 0: 'ok', 1: 'cancelled', 2: 'no-password' };
function native(file: string, unpacked: string): string {
  return app.isPackaged ? join(process.resourcesPath, 'mo-khoa', file) : join(app.getAppPath(), 'out-native', unpacked, file);
}
const windowNumber = (window: BaseWindow): string => {
  const handle = window.getNativeWindowHandle();
  return (handle.length >= 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE())).toString();
};

/** pkcheck: 0 đã xác nhận, 1 bị từ chối, 2 không có nơi để hỏi, 3 người dùng đóng hộp thoại. */
async function ubuntu(): Promise<AuthResult> {
  // Tài khoản không có mật khẩu thì polkit cho qua mà không hỏi gì.
  const account = await run('passwd', ['-S']);
  if (account.code === 0 && account.output.trim().split(/\s+/)[1] === 'NP') return 'no-password';
  const { code } = await run('pkcheck', ['--action-id', ACTION, '--process', String(process.pid), '--allow-user-interaction']);
  return code === 0 ? 'ok' : code === 1 || code === 3 ? 'cancelled' : 'unavailable';
}

async function ask(window: BaseWindow, purpose: AuthPurpose): Promise<AuthResult> {
  if (process.platform === 'linux') return ubuntu();
  const { code } = process.platform === 'darwin'
    ? await run(native('WebCRM', `mac-${process.arch}`), [MAC[purpose]])
    : await run(native('mo-khoa.exe', 'win'), [WINDOWS[purpose], windowNumber(window)]);
  return code === null ? 'unavailable' : HELPER[code] ?? 'unavailable';
}

let asking = false;
/** Mỗi lúc chỉ có một hộp thoại. */
export async function askOwner(window: BaseWindow, purpose: AuthPurpose): Promise<AuthResult> {
  if (asking) return 'cancelled';
  asking = true;
  try {
    return await ask(window, purpose);
  } catch (error) {
    console.error('[webcrm] Không hỏi được mật khẩu máy:', error);
    return 'unavailable';
  } finally {
    asking = false;
  }
}

const SET_PASSWORD: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'Cài đặt hệ thống, mục Người dùng & Nhóm', win32: 'Cài đặt, mục Tài khoản, Tùy chọn đăng nhập', linux: 'Cài đặt, mục Người dùng'
};
/** false: người dùng thôi. Máy không có gì để hỏi thì báo lỗi kèm cách sửa, chứ không cho xem. */
export async function requireOwner(window: BaseWindow, purpose: AuthPurpose): Promise<boolean> {
  const result = await askOwner(window, purpose);
  if (result === 'no-password') throw new Error(`Máy này chưa có mật khẩu đăng nhập nên WebCRM không cho xem mật khẩu đã lưu. Hãy đặt mật khẩu ở ${SET_PASSWORD[process.platform] ?? 'phần Cài đặt của máy'} rồi thử lại. Việc tự điền vẫn dùng được.`);
  if (result === 'unavailable') throw new Error('Không mở được cửa sổ hỏi mật khẩu đăng nhập của máy nên WebCRM không cho xem mật khẩu đã lưu. Hãy mở lại WebCRM rồi thử lần nữa.');
  return result === 'ok';
}
