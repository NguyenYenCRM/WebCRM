const { join } = require('node:path');
const { author } = require('./package.json');

/** Bản cho macOS 10.15 đến 12: Electron 32 là dòng cuối còn chạy trên Catalina. Tạo bằng scripts/build-mac.mjs. */
const legacy = process.env.WEBCRM_LEGACY === '1';

/** Khóa các cửa sau của Electron: không cho chạy như Node, không gỡ lỗi từ dòng lệnh, chỉ nạp mã trong app.asar. */
async function lockFuses(context) {
  const { flipFuses, FuseVersion, FuseV1Options } = await import('@electron/fuses');
  const { appOutDir, electronPlatformName: platform, packager } = context;
  const name = packager.appInfo.productFilename;
  const mac = platform === 'darwin';
  const app = join(appOutDir, `${name}.app`);
  const binary = mac ? app : join(appOutDir, platform === 'win32' ? `${name}.exe` : packager.executableName);
  await flipFuses(binary, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: platform !== 'linux',
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false
  });
}

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'com.webcrm.browser',
  productName: 'WebCRM',
  copyright: author,
  ...(legacy ? { electronVersion: '32.3.3' } : {}),
  directories: { output: legacy ? 'dist-legacy' : 'dist', buildResources: 'build' },
  files: [{ from: legacy ? 'out-legacy' : 'out', to: 'out' }, 'package.json', { from: 'build', to: 'build', filter: ['icon.png'] }, { from: 'resources', to: 'resources', filter: ['blocklist.bin', 'adblock.json.gz', 'adblock-LICENSE.txt'] }],
  // Định dạng .deb bắt buộc có trang chủ và email; dự án chưa có nên dùng tên miền giữ chỗ .invalid.
  extraMetadata: { homepage: 'https://webcrm.invalid' },
  asar: true,
  publish: null,
  electronLanguages: ['vi', 'en', 'en-US'],
  afterPack: lockFuses,
  // Chương trình nhỏ hỏi mật khẩu đăng nhập máy, do scripts/build-unlock.mjs tạo.
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'build/icon.ico', extraResources: [{ from: 'out-native/win', to: 'mo-khoa' }] },
  nsis: {
    oneClick: true, // cài thẳng cho người dùng hiện tại, không hỏi gì và không cần quyền quản trị
    perMachine: false,
    deleteAppDataOnUninstall: false,
    differentialPackage: false,
    installerLanguages: ['vi_VN'],
    language: '1066',
    shortcutName: 'WebCRM',
    artifactName: 'WebCRM-${version}-Windows-Setup.${ext}'
  },
  linux: {
    target: [{ target: 'deb', arch: ['x64'] }],
    icon: 'icon-linux',
    category: 'Network;WebBrowser',
    mimeTypes: ['x-scheme-handler/http', 'x-scheme-handler/https'],
    desktop: { entry: { StartupWMClass: 'webcrm' } },
    maintainer: `${author} <webcrm@webcrm.invalid>`,
    synopsis: 'Trình duyệt web WebCRM'
  },
  deb: {
    artifactName: 'WebCRM-${version}-Ubuntu.${ext}',
    // ffmpeg ghép hình với tiếng và đổi sang MP3 cho phần tải video.
    depends: ['ffmpeg', 'libgtk-3-0', 'libnotify4', 'libnss3', 'libxss1', 'libxtst6', 'xdg-utils', 'libatspi2.0-0', 'libuuid1', 'libsecret-1-0', 'libasound2', 'libgbm1', 'polkitd | policykit-1'],
    // Luật này cho pkcheck hỏi lại mật khẩu của người đang đăng nhập.
    fpm: [`${join(__dirname, 'native/mo-khoa/com.webcrm.browser.policy')}=/usr/share/polkit-1/actions/com.webcrm.browser.policy`]
  },
  mac: {
    // scripts/build-mac.mjs ghép hai bản này thành một ứng dụng chạy trên cả hai loại chip, rồi mới ký.
    target: [{ target: 'dir', arch: ['arm64', 'x64'] }],
    icon: 'build/icon.icns',
    category: 'public.app-category.productivity',
    identity: null,
    extraResources: [
      { from: 'out-native/mac-${arch}', to: 'mo-khoa' },
      // Tạo bởi scripts/build-mac.mjs, chỉ trên máy Mac.
      ...(process.platform === 'darwin' ? [{ from: 'vendor/keychain/${arch}/keychain.node', to: 'keychain.node' }] : []),
      ...(legacy ? [{ from: 'vendor/sqlite/electron-v128-darwin-${arch}/better_sqlite3.node', to: 'better_sqlite3.node' }] : [])
    ],
    extendInfo: {
      // Cho phép chọn WebCRM làm trình duyệt mặc định trên Mac.
      CFBundleURLTypes: [{ CFBundleURLName: 'Địa chỉ web', CFBundleTypeRole: 'Viewer', CFBundleURLSchemes: ['http', 'https'] }],
      NSCameraUsageDescription: 'Website bạn cho phép trong WebCRM muốn dùng camera.',
      NSMicrophoneUsageDescription: 'Website bạn cho phép trong WebCRM muốn dùng micro.',
      NSLocationUsageDescription: 'Website bạn cho phép trong WebCRM muốn biết vị trí của bạn.',
      NSLocationWhenInUseUsageDescription: 'Website bạn cho phép trong WebCRM muốn biết vị trí của bạn.'
    }
  }
};
