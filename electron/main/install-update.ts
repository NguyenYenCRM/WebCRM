import { execFile, spawn } from 'node:child_process';
import { constants, existsSync } from 'node:fs';
import { access, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { app } from 'electron';
import type { UpdateWay } from '../../shared/update-api';
import { CLAIM_FLAG, keyToHandOver } from './keychain';

const run = promisify(execFile);

/**
 * Chờ WebCRM thoát hẳn rồi đổi chỗ hai ứng dụng. Đổi tên trong cùng một ổ đĩa gần như tức thời; hỏng ở bước nào thì bản cũ được trả lại.
 * $1 mã tiến trình, $2 ứng dụng đang dùng, $3 bản mới, $4 chỗ để tạm bản cũ, $5 là 1 thì mở bản mới lên trước, 0 thì mở phía sau cửa sổ đang dùng, $6 cdhash của bản mới.
 * Đầu vào chuẩn là khóa trong Chuỗi khóa (electron/main/keychain.ts); chỉ trao cho đúng bản mới đã kiểm tra, và không bao giờ nằm trong tham số hay trên đĩa.
 */
const MAC_SWAP = `trap '' HUP TERM
IFS= read -r key
n=0
while kill -0 "$1" 2>/dev/null; do n=$((n+1)); [ $n -gt 300 ] && exit 1; sleep 0.2; done
if [ -d "$3" ]; then
  rm -rf "$4"
  if mv "$2" "$4"; then
    if mv "$3" "$2"; then rm -rf "$4"; new=1; else rm -rf "$2"; mv "$4" "$2"; fi
  fi
fi
if [ "$new" = 1 ] && [ -n "$key" ] && [ -n "$6" ] && /usr/bin/codesign --verify --strict "$2" && /usr/bin/codesign -dvvv "$2" 2>&1 | grep -qx "CDHash=$6"; then
  printf '%s\\n' "$key" | "$2/Contents/MacOS/WebCRM" ${CLAIM_FLAG} &
  claim=$!
  n=0
  while kill -0 $claim 2>/dev/null; do n=$((n+1)); [ $n -gt 100 ] && kill -9 $claim; sleep 0.2; done
fi
if [ "$5" = 1 ]; then open "$2"; else open -g "$2"; fi
exit 0`;

/** Chạy bằng quyền quản trị. Chép vào thư mục riêng của root rồi mới so mã, để không ai đổi được file sau khi đã kiểm tra. */
const UBUNTU_INSTALL = `set -e
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
cp -- "$1" "$d/webcrm.deb"
echo "$2  $d/webcrm.deb" | sha256sum -c --quiet -
DEBIAN_FRONTEND=noninteractive apt-get install -y "$d/webcrm.deb"`;

const macApp = (): string => resolve(process.execPath, '../../..');
const writable = (path: string): Promise<boolean> => access(path, constants.W_OK).then(() => true, () => false);

interface Prepared { way: UpdateWay; path: string; cdhash?: string }

/** Xem máy này tự cài được tới đâu, và chuẩn bị sẵn mọi thứ tốn thời gian để lúc thoát chỉ còn việc thay file. */
export async function prepareInstall(file: string, version: string, folder: string): Promise<Prepared> {
  const manual = { way: 'manual' as const, path: file };
  if (!app.isPackaged) return manual;
  if (process.platform === 'win32') {
    // Bản giải nén chạy thẳng, không qua bộ cài, thì không có trình gỡ cài đặt bên cạnh.
    return existsSync(join(dirname(process.execPath), 'Uninstall WebCRM.exe')) ? { way: 'self', path: file } : manual;
  }
  if (process.platform === 'linux') {
    return run('pkexec', ['--version']).then(() => ({ way: 'password' as const, path: file }), () => manual);
  }
  const current = macApp();
  // Mở thẳng từ thư mục Tải xuống thì macOS chạy một bản sao chỉ đọc (App Translocation).
  if (!current.endsWith('.app') || current.includes('/AppTranslocation/') || !(await writable(current)) || !(await writable(dirname(current)))) return manual;
  // macOS có thể không cho ứng dụng chưa có chữ ký Apple đụng tới ứng dụng khác, kể cả chính nó.
  return unpackForMac(file, version, folder).then((next) => ({ way: 'self' as const, ...next }), (error: unknown) => {
    console.error('[webcrm] Không chuẩn bị được bản mới:', error);
    return manual;
  });
}

async function unpackForMac(file: string, version: string, folder: string): Promise<{ path: string; cdhash: string }> {
  const stage = join(folder, `moi-${version}`);
  const next = join(stage, 'WebCRM.app');
  // Dùng công cụ của hệ điều hành: module fs của Electron coi app.asar là thư mục nên không chép và không xóa được.
  await run('/bin/rm', ['-rf', stage]);
  await mkdir(stage);
  await run('/usr/bin/ditto', ['-x', '-k', file, stage]);
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', next], { maxBuffer: 1e7 });
  const read = async (key: string): Promise<string> => (await run('/usr/libexec/PlistBuddy', ['-c', `Print :${key}`, join(next, 'Contents/Info.plist')])).stdout.trim();
  if (await read('CFBundleIdentifier') !== 'com.webcrm.browser' || await read('CFBundleShortVersionString') !== version) throw new Error('Ứng dụng trong file tải về không đúng bản đã công bố');
  const { stderr } = await run('/usr/bin/codesign', ['-dvvv', next], { maxBuffer: 1e7 });
  return { path: next, cdhash: /^CDHash=([0-9a-f]+)$/m.exec(stderr)?.[1] ?? '' };
}

/**
 * Gọi khi ứng dụng sắp thoát. Việc cài chạy ở tiến trình riêng, tiếp tục sau khi WebCRM đã đóng, rồi mở bản mới.
 * Trên Windows không dùng /S: bộ cài hiện khung "đang cài", để người dùng biết máy đang làm gì, và tự mở WebCRM khi xong.
 */
export function installAfterQuit({ path, cdhash = '' }: Pick<Prepared, 'path' | 'cdhash'>, inFront: boolean): void {
  const mac = process.platform === 'darwin';
  const [command, args] = process.platform === 'win32'
    ? [path, ['--updated']] as const
    : ['/bin/sh', ['-c', MAC_SWAP, 'webcrm', String(process.pid), macApp(), path, join(dirname(macApp()), '.WebCRM-cu.app'), inFront ? '1' : '0', cdhash]] as const;
  const child = spawn(command, args, { detached: true, stdio: [mac ? 'pipe' : 'ignore', 'ignore', 'ignore'], cwd: dirname(path) });
  child.on('error', (error) => console.error('[webcrm] Cài bản mới:', error));
  child.stdin?.on('error', () => undefined);
  child.stdin?.end(`${keyToHandOver()}\n`);
  child.unref();
}

/** Ubuntu hỏi mật khẩu bằng hộp thoại của hệ điều hành. `refused`: người dùng bấm Hủy. */
export async function installWithPassword(path: string, sha256: string): Promise<'done' | 'refused' | 'failed'> {
  try {
    await run('pkexec', ['/bin/sh', '-c', UBUNTU_INSTALL, 'webcrm', path, sha256], { maxBuffer: 1e7 });
    return 'done';
  } catch (error) {
    if ((error as { code?: unknown }).code === 126) return 'refused';
    console.error('[webcrm] Cài bản mới:', error);
    return 'failed';
  }
}
