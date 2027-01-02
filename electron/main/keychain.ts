import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** native/keychain.c. Số trả về là mã lỗi của macOS, 0 là xong. */
interface Keychain {
  read(): [account: Buffer, key: Buffer] | number;
  claim(account: Buffer, key: Buffer): number;
  restore(): number;
}

/** Bản cũ mở bản mới với tham số này để trao khóa qua đầu vào chuẩn; bản mới cất khóa rồi thoát ngay, không mở cửa sổ. */
export const CLAIM_FLAG = '--nhan-khoa';

function load(): Keychain | null {
  const file = join(process.resourcesPath ?? '', 'keychain.node');
  if (process.platform !== 'darwin' || !existsSync(file)) return null;
  try {
    const module = { exports: {} };
    process.dlopen(module, file);
    return module.exports as Keychain;
  } catch (error) {
    console.error('[webcrm] Chuỗi khóa:', error);
    return null;
  }
}

/** Khóa để trao cho bản mới; chuỗi rỗng khi không đọc được mà không phải hỏi người dùng. Khi đó macOS sẽ hỏi ở bản mới như trước. */
export function keyToHandOver(): string {
  if (process.argv.includes('--use-mock-keychain')) return '';
  const entry = load()?.read();
  return Array.isArray(entry) ? entry.map((part) => part.toString('base64')).join(':') : '';
}

/** Chạy trước mọi thứ khác của ứng dụng, vì Chromium đọc khóa ngay khi khởi động. */
export function settleKeychain(): void {
  if (process.platform !== 'darwin') return;
  if (process.argv.includes(CLAIM_FLAG)) {
    let status: number | undefined;
    try {
      const [account, key] = readFileSync(0, 'utf8').trim().split(':').map((part) => Buffer.from(part, 'base64'));
      if (account && key) status = load()?.claim(account, key);
    } catch (error) {
      console.error('[webcrm] Nhận khóa:', error);
    }
    if (status !== 0) console.error('[webcrm] Chưa nhận được khóa, mã', status);
    process.exit(status === 0 ? 0 : 1);
  }
  if (process.argv.includes('--use-mock-keychain')) return;
  const status = load()?.restore();
  if (status) console.error('[webcrm] Chưa khôi phục được khóa, mã', status);
}
