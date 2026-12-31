import { describe, expect, it } from 'vitest';
import { fileNameFor, isNewer, isRepository, parseRelease } from '../../shared/update';

const REPO = 'ten/webcrm-tai-ve';
const mac = { platform: 'darwin', arch: 'arm64', system: '15.2.0' };
const asset = (name: string, changes: Record<string, unknown> = {}) => ({
  name, size: 10, digest: `sha256:${'a'.repeat(64)}`, browser_download_url: `https://github.com/${REPO}/releases/download/v1.2.3/${name}`, ...changes
});
const release = (assets: unknown[], changes: Record<string, unknown> = {}) => ({ tag_name: 'v1.2.3', body: 'Có gì mới', assets, ...changes });

describe('so sánh phiên bản', () => {
  it('so theo số, không theo chữ', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('v1.0.0', '0.99.99')).toBe(true);
    expect(isNewer('0.7.0', '0.7.0')).toBe(false);
    expect(isNewer('0.6.9', '0.7.0')).toBe(false);
    expect(isNewer('1.0.0-beta', '0.7.0')).toBe(false);
  });
});

describe('chọn file cho từng máy', () => {
  it.each([
    ['win32', 'x64', '10.0.19045', 'WebCRM-1.2.3-Windows-Setup.exe'],
    ['darwin', 'arm64', '13.0', 'WebCRM-1.2.3-Mac.zip'],
    ['darwin', 'x64', '26.1', 'WebCRM-1.2.3-Mac.zip'],
    ['darwin', 'x64', '10.15.7', 'WebCRM-1.2.3-Mac-Catalina-den-Monterey.zip'],
    ['darwin', 'arm64', '12.7.6', 'WebCRM-1.2.3-Mac-Catalina-den-Monterey.zip'],
    ['linux', 'x64', '6.8.0', 'WebCRM-1.2.3-Ubuntu.deb'],
    ['linux', 'arm64', '6.8.0', null]
  ])('%s %s %s', (platform, arch, system, name) => expect(fileNameFor('1.2.3', { platform, arch, system })).toBe(name));
});

describe('đọc bản phát hành từ GitHub', () => {
  it('nhận đúng file, mã và ghi chú', () => {
    const parsed = parseRelease(release([asset('WebCRM-1.2.3-Windows-Setup.exe'), asset('WebCRM-1.2.3-Mac.zip')]), REPO, mac);
    expect(parsed).toMatchObject({ version: '1.2.3', notes: 'Có gì mới', file: { name: 'WebCRM-1.2.3-Mac.zip', sha256: 'a'.repeat(64) } });
  });
  it.each([
    ['địa chỉ ở kho khác', { browser_download_url: 'https://github.com/ke-xau/kho/releases/download/v1.2.3/WebCRM-1.2.3-Mac.zip' }],
    ['địa chỉ không phải GitHub', { browser_download_url: 'http://github.com.ke-xau.vn/x' }],
    ['thiếu mã SHA-256', { digest: null }],
    ['kích thước sai', { size: -1 }]
  ])('bỏ file có %s', (_what, changes) => {
    expect(parseRelease(release([asset('WebCRM-1.2.3-Mac.zip', changes)]), REPO, mac)?.file).toBeNull();
  });
  it('bỏ bản nháp, bản thử và dữ liệu lạ', () => {
    for (const bad of [null, 'x', {}, release([], { draft: true }), release([], { prerelease: true }), release([], { tag_name: '../../x' })]) {
      expect(parseRelease(bad, REPO, mac)).toBeNull();
    }
  });
});

it('tên kho', () => {
  expect(isRepository('ten/WebCRM')).toBe(true);
  for (const bad of ['', 'ten', 'ten/', 'ten/..', 'a/b/c', 'ten/x?y', null]) expect(isRepository(bad)).toBe(false);
});
