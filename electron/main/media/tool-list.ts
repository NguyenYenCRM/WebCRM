/**
 * Bộ công cụ mà WebCRM tải từ nơi phát hành chính thức khi người dùng bấm cài, không nằm trong bộ cài.
 * Chúng chạy như chương trình riêng. Giấy phép: yt-dlp (bản đóng gói) và ffmpeg GPL-3.0, QuickJS-NG và Deno MIT.
 * Phiên bản ffmpeg, QuickJS-NG và Deno được khóa bằng mã SHA-256; yt-dlp luôn lấy bản mới nhất vì các trang video đổi liên tục.
 */
export interface ToolFile {
  tool: 'yt-dlp' | 'ffmpeg' | 'js';
  /** Tên file sau khi cài. */
  name: string;
  url: string;
  /** null: đối chiếu với danh sách mã của bản mới nhất. */
  sha256: string | null;
  bytes: number;
  packed: 'gzip' | 'zip' | null;
}

export const YT_DLP = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
const FFMPEG = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/';
const QUICKJS = 'https://github.com/quickjs-ng/quickjs/releases/download/v0.19.0/';
const DENO = 'https://github.com/denoland/deno/releases/download/v2.9.10/';

const ytDlp = (asset: string, bytes: number): ToolFile => ({ tool: 'yt-dlp', name: asset, url: YT_DLP + asset, sha256: null, bytes, packed: null });
const ffmpeg = (asset: string, bytes: number, sha256: string): ToolFile => ({ tool: 'ffmpeg', name: asset.startsWith('ffmpeg-win') ? 'ffmpeg.exe' : 'ffmpeg', url: `${FFMPEG}${asset}.gz`, sha256, bytes, packed: 'gzip' });

/** `release` là os.release(); trên macOS số đầu 21 ứng với macOS 12. */
export function toolFiles(platform: string, arch: string, release: string): ToolFile[] | null {
  if (platform === 'win32') {
    return [
      ytDlp('yt-dlp.exe', 23_676_803),
      ffmpeg('ffmpeg-win32-x64', 29_581_307, '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77'),
      { tool: 'js', name: 'qjs.exe', url: `${QUICKJS}qjs-windows-x86_64.exe`, sha256: 'b1315b129faab4fd7fa466946289f33446917476e86cbb5ad523124318e6628c', bytes: 1_979_896, packed: null }
    ];
  }
  if (platform === 'linux' && arch === 'x64') {
    // ffmpeg lấy từ Ubuntu (bộ cài .deb đòi sẵn): bản tĩnh cho Linux của ffmpeg-static sập khi đọc luồng MPEG-TS.
    return [
      ytDlp('yt-dlp_linux', 41_443_808),
      { tool: 'js', name: 'qjs', url: `${QUICKJS}qjs-linux-x86_64`, sha256: 'a3ccc5e977de30b9441a9100fa07479f2e307330d9df6cd62dec0ea7e14393cb', bytes: 2_813_896, packed: null }
    ];
  }
  if (platform !== 'darwin') return null;
  const modern = parseInt(release) >= 21;
  // ffmpeg cho chip Apple đòi macOS 12; macOS 11 dùng bản Intel qua Rosetta.
  const arm = arch === 'arm64' && modern;
  const files = [
    ytDlp('yt-dlp_macos', 37_929_376),
    arm
      ? ffmpeg('ffmpeg-darwin-arm64', 19_246_198, '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa')
      : ffmpeg('ffmpeg-darwin-x64', 25_296_431, '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106')
  ];
  // Bản QuickJS-NG cho Mac đòi macOS 26, nên Mac dùng Deno (từ macOS 12). Máy cũ hơn thiếu phần này: YouTube có thể không tải được.
  if (modern) {
    files.push(arm
      ? { tool: 'js', name: 'deno', url: `${DENO}deno-aarch64-apple-darwin.zip`, sha256: 'ca251cc3a3e5372d6e3e45fe897f618b85b810996d23397d5c07c2581e7d0b85', bytes: 39_611_127, packed: 'zip' }
      : { tool: 'js', name: 'deno', url: `${DENO}deno-x86_64-apple-darwin.zip`, sha256: '23cf3f22b41bed39eb3b417f75420125241a6813f82d2e13c582b3d7da54f26c', bytes: 44_117_220, packed: 'zip' });
  }
  return files;
}

/** Tìm mã của một file trong SHA2-256SUMS. */
export function checksumOf(list: string, name: string): string | null {
  for (const line of list.split('\n')) {
    const [hash, file] = line.trim().split(/\s+\*?/);
    if (file === name && /^[0-9a-f]{64}$/.test(hash ?? '')) return hash!;
  }
  return null;
}
