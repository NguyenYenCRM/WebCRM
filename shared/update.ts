/** Phần thuần logic của việc cập nhật: đọc phiên bản, chọn đúng file cho từng máy. */
export interface Machine {
  platform: string;
  arch: string;
  /** Phiên bản hệ điều hành, ví dụ "10.15.7". */
  system: string;
}
export interface ReleaseFile {
  name: string;
  url: string;
  size: number;
  sha256: string;
}
export interface Release {
  version: string;
  notes: string;
  file: ReleaseFile | null;
}

const FILE_MAX = 1_000_000_000;

export function parseVersion(text: unknown): [number, number, number] | null {
  const match = typeof text === 'string' ? /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(text) : null;
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function isNewer(candidate: string, current: string): boolean {
  const [a, b] = [parseVersion(candidate), parseVersion(current)];
  if (!a || !b) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i]! > b[i]!;
}

export function isRepository(text: unknown): text is string {
  return typeof text === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/.test(text) && !/\/\.{1,2}$/.test(text);
}

/** Tên file phải khớp với tên mà electron-builder.cjs, scripts/build-mac.mjs và .github/workflows/mobile.yml đặt. Null khi không có bản cho máy này. */
export function fileNameFor(version: string, { platform, arch, system }: Machine): string | null {
  switch (platform) {
    case 'win32': return `WebCRM-${version}-Windows-Setup.exe`;
    // Chọn theo macOS đang chạy: máy vừa nâng lên macOS 13 sẽ chuyển sang bản chính.
    case 'darwin': return Number.parseInt(system, 10) >= 13 ? `WebCRM-${version}-Mac.zip` : `WebCRM-${version}-Mac-Catalina-den-Monterey.zip`;
    case 'linux': return arch === 'x64' ? `WebCRM-${version}-Ubuntu.deb` : null;
    case 'android': return `WebCRM-${version}-Android.apk`;
    default: return null;
  }
}

/** Đọc câu trả lời của GitHub. Dữ liệu từ ngoài nên mọi trường đều được kiểm tra; null khi không dùng được. */
export function parseRelease(value: unknown, repository: string, machine: Machine): Release | null {
  const release = asObject(value);
  const parts = parseVersion(release['tag_name']);
  if (!parts || release['draft'] === true || release['prerelease'] === true) return null;
  const version = parts.join('.');
  const name = fileNameFor(version, machine);
  const assets = Array.isArray(release['assets']) ? release['assets'].map(asObject) : [];
  const asset = assets.find((a) => name !== null && a['name'] === name);
  return {
    version,
    notes: typeof release['body'] === 'string' ? release['body'].slice(0, 5000) : '',
    file: asset ? parseFile(asset, repository) : null
  };
}

function parseFile(asset: Record<string, unknown>, repository: string): ReleaseFile | null {
  const { name, size, digest, browser_download_url: url } = asset;
  const sha256 = typeof digest === 'string' ? /^sha256:([0-9a-f]{64})$/.exec(digest)?.[1] : undefined;
  const prefix = `https://github.com/${repository}/releases/download/`;
  if (typeof url !== 'string' || !url.toLowerCase().startsWith(prefix.toLowerCase()) || !sha256) return null;
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0 || size > FILE_MAX) return null;
  return { name: String(name), url, size, sha256 };
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}
