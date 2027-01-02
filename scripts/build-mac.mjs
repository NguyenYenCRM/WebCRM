/**
 * Tạo ứng dụng Mac chạy trên cả chip Apple và chip Intel, đóng thành .dmg (để cài) và .zip (cho phần tự cập nhật) trong dist/.
 *   node scripts/build-mac.mjs            macOS 13 trở lên (Electron mới)
 *   node scripts/build-mac.mjs --legacy   macOS 10.15 đến 12 (Electron 32)
 * Trên Mac dùng lipo, codesign, ditto và hdiutil có sẵn. Trên Linux không đóng gói được, vì chương trình hỏi mật khẩu máy viết bằng Swift.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';

const legacy = process.argv.includes('--legacy');
const onMac = process.platform === 'darwin';
const env = { ...process.env, WEBCRM_LEGACY: legacy ? '1' : '0' };
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit', env });
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const output = legacy ? 'dist-legacy' : 'dist';

if (legacy) run('node', ['scripts/fetch-sqlite.mjs']);
run('node', ['scripts/build-unlock.mjs', '--can']);
// Phần trao khóa trong Chuỗi khóa khi tự cập nhật. Cần Xcode Command Line Tools và bộ tiêu đề đi kèm Node.
for (const [arch, target] of onMac ? [['arm64', 'arm64'], ['x64', 'x86_64']] : []) {
  const folder = join('vendor/keychain', arch);
  mkdirSync(folder, { recursive: true });
  run('clang', ['-bundle', '-undefined', 'dynamic_lookup', '-O2', '-Wall', '-Wno-unused-parameter', '-arch', target, '-mmacosx-version-min=10.15', '-DNAPI_VERSION=8', '-DNODE_GYP_MODULE_NAME=keychain',
    '-I', resolve(process.execPath, '../../include/node'), '-framework', 'Security', '-framework', 'CoreFoundation', '-o', join(folder, 'keychain.node'), 'native/keychain.c']);
}
run('npx', ['electron-vite', 'build']);
if (legacy && readFileSync('out-legacy/main/main.js', 'utf8').includes('require("node:sqlite")')) throw new Error('Bản cho Mac cũ còn nạp node:sqlite, Electron 32 sẽ không mở được.');
run('npx', ['electron-builder', '--config', 'electron-builder.cjs', '--mac', '--publish', 'never']);

const arm = join(output, 'mac-arm64/WebCRM.app');
const intel = join(output, 'mac/WebCRM.app');
const folder = join(output, 'mac-universal');
const app = join(folder, 'WebCRM.app');
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
cpSync(arm, app, { recursive: true, verbatimSymlinks: true });

function list(root, at = '') {
  return readdirSync(join(root, at)).flatMap((name) => {
    const path = join(at, name);
    return lstatSync(join(root, path)).isDirectory() ? list(root, path) : [path];
  });
}

function isMachO(file) {
  const bytes = Buffer.alloc(4);
  const fd = openSync(file, 'r');
  readSync(fd, bytes, 0, 4, 0);
  closeSync(fd);
  return bytes.readUInt32LE() === 0xfeedfacf;
}

const armFiles = new Set(list(arm));
const intelFiles = new Set(list(intel));
/** File chỉ dùng cho một loại chip có tên chip trong tên file, ví dụ v8_context_snapshot.arm64.bin. */
const perChip = /arm64|x86_64/;
/** Chữ ký cũ không còn giá trị sau khi ghép và được tạo lại ở bước ký. */
const signature = /_CodeSignature\//;
let merged = 0;

for (const path of new Set([...armFiles, ...intelFiles])) {
  if (signature.test(path)) continue;
  const [a, b, target] = [join(arm, path), join(intel, path), join(app, path)];
  if (!armFiles.has(path) || !intelFiles.has(path)) {
    if (!perChip.test(path)) throw new Error(`Chỉ có ở một loại chip: ${path}`);
    if (!armFiles.has(path)) cpSync(b, target);
    continue;
  }
  if (lstatSync(a).isSymbolicLink()) {
    if (readlinkSync(a) !== readlinkSync(b)) throw new Error(`Liên kết khác nhau: ${path}`);
  } else if (isMachO(a)) {
    const { mode } = lstatSync(a);
    run(onMac ? 'lipo' : 'llvm-lipo', ['-create', a, b, '-output', target]);
    chmodSync(target, mode);
    merged += 1;
  } else if (!readFileSync(a).equals(readFileSync(b))) throw new Error(`Nội dung khác nhau: ${path}`);
}
console.log(`Đã ghép ${merged} file chạy cho hai loại chip.`);

// Ký tạm (ad-hoc): Mac chip Apple từ chối ứng dụng không có chữ ký hợp lệ.
if (onMac) run('codesign', ['--force', '--deep', '--sign', '-', app]);
else run('rcodesign', ['sign', app]);

const zip = resolve('dist', `WebCRM-${version}-Mac${legacy ? '-Catalina-den-Monterey' : ''}.zip`);
mkdirSync('dist', { recursive: true });
if (existsSync(zip)) rmSync(zip);
if (onMac) run('ditto', ['-c', '-k', '--keepParent', app, zip]);
else execFileSync('zip', ['-qry', zip, 'WebCRM.app'], { cwd: folder, stdio: 'inherit' });
console.log('Xong:', zip);

if (onMac) {
  // Mở file .dmg ra là thấy WebCRM bên cạnh thư mục Ứng dụng để kéo sang.
  const stage = join(output, 'dmg');
  const dmg = zip.replace(/zip$/, 'dmg');
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage);
  run('ditto', [app, join(stage, 'WebCRM.app')]);
  symlinkSync('/Applications', join(stage, 'Applications'));
  const create = () => run('hdiutil', ['create', '-volname', 'WebCRM', '-srcfolder', stage, '-fs', 'HFS+', '-format', 'UDZO', '-ov', dmg]);
  try { create(); } catch { create(); } // hdiutil đôi khi báo "Resource busy" ở lần đầu
  run('hdiutil', ['verify', dmg]);
  console.log('Xong:', dmg);
}
