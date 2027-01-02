/**
 * Dịch chương trình nhỏ hỏi mật khẩu đăng nhập máy (native/mo-khoa) bằng công cụ có sẵn của hệ máy đang dùng, vào out-native/.
 * Mac cần Xcode Command Line Tools. Windows dùng csc.exe của .NET Framework. Ubuntu chỉ cần file luật của polkit nên không phải dịch gì.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const source = join('native', 'mo-khoa');
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });

if (process.platform === 'darwin') {
  for (const [name, arch] of [['arm64', 'arm64'], ['x64', 'x86_64']]) {
    const folder = join('out-native', `mac-${name}`);
    mkdirSync(folder, { recursive: true });
    // Chip Apple chỉ có từ macOS 11. Hộp thoại của macOS lấy tên file chạy làm tên ứng dụng.
    run('xcrun', ['swiftc', '-O', '-target', `${arch}-apple-macosx${arch === 'arm64' ? '11.0' : '10.15'}`, join(source, 'Mac.swift'), '-o', join(folder, 'WebCRM'),
      '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', join(source, 'Mac-Info.plist')]);
  }
} else if (process.platform === 'win32') {
  const folder = join('out-native', 'win');
  mkdirSync(folder, { recursive: true });
  const windows = process.env.SystemRoot ?? 'C:\\Windows';
  const net = join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const references = [
    join(windows, 'System32', 'WinMetadata', 'Windows.Foundation.winmd'), join(windows, 'System32', 'WinMetadata', 'Windows.Security.winmd'),
    join(net, 'System.Runtime.dll'), join(net, 'System.Runtime.InteropServices.WindowsRuntime.dll'), join(net, 'System.Runtime.WindowsRuntime.dll'), 'System.Windows.Forms.dll'
  ];
  run(join(net, 'csc.exe'), ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/utf8output', '/codepage:65001', `/win32icon:${join('build', 'icon.ico')}`,
    `/out:${join(folder, 'mo-khoa.exe')}`, ...references.map((r) => `/reference:${r}`), join(source, 'Windows.cs')]);
} else if (process.argv.includes('--can')) throw new Error('Phải đóng gói bản này trên đúng hệ máy của nó: thiếu chương trình hỏi mật khẩu máy thì không ai xem được mật khẩu đã lưu.');
