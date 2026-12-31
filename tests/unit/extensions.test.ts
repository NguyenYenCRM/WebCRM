import { describe, expect, it } from 'vitest';
import { hasApi, matchesHost, mayAccess, openableUrl, visibleTab } from '../../electron/main/extensions/access';
import { filtersNetwork, iconPath, limitsOf, localize, parseManifest, permissionsOf, type Manifest } from '../../electron/main/extensions/manifest';
import { idFromKey, readCrx, readZip, safePath } from '../../electron/main/extensions/package-file';
import { decideNavigation } from '../../electron/main/navigation-manager';
import { storeId } from '../../shared/extensions';
import { makeCrx, makeSigner, makeZip } from '../fixtures/crx';

const manifest = (extra: Partial<Manifest> = {}): Manifest => ({ manifest_version: 3, name: 'Thử', version: '1.0', ...extra });

describe('gói tiện ích', () => {
  const signer = makeSigner();
  const files = { 'manifest.json': '{"a":1}', 'thư mục/tệp.js': 'x'.repeat(5000) };
  const crx = makeCrx(files, signer);

  it('đọc zip và crx đã ký, mã tiện ích lấy từ khóa', () => {
    const found = readCrx(crx);
    expect(found.id).toBe(signer.id);
    expect(idFromKey(Buffer.from(found.key, 'base64'))).toBe(signer.id);
    expect([...found.files.keys()]).toEqual(Object.keys(files));
    expect(found.files.get('thư mục/tệp.js')!.toString()).toBe(files['thư mục/tệp.js']);
  });
  it('từ chối gói bị sửa dù chỉ một byte, và gói thiếu chữ ký', () => {
    const changed = Buffer.from(crx);
    changed[crx.length - 60]! ^= 1;
    expect(() => readCrx(changed)).toThrow('Chữ ký');
    const start = Buffer.from('Cr24\x03\0\0\0\0\0\0\0', 'latin1');
    expect(() => readCrx(Buffer.concat([start, makeZip(files)]))).toThrow('hỏng');
    expect(() => readCrx(Buffer.from('Cr24\x02\0\0\0\0\0\0\0', 'latin1'))).toThrow('định dạng cũ');
  });
  it('không cho file thoát khỏi thư mục của tiện ích', () => {
    for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:\\x', 'a/..\\..\\x', 'a\0b', '']) expect(safePath(bad), bad).toBeNull();
    expect(safePath('./a//b.js')).toBe('a/b.js');
    expect(() => readZip(makeZip({ '../ngoai.txt': 'x' }))).toThrow('hỏng');
    expect(() => readZip(Buffer.from('không phải zip'))).toThrow('hỏng');
  });
});

describe('manifest', () => {
  it('nhận chú thích và BOM, từ chối theme và định dạng lạ', () => {
    expect(parseManifest('\uFEFF{\n// chú thích\n"manifest_version":3,"name":"a","version":"1.2"}').name).toBe('a');
    expect(() => parseManifest('{"manifest_version":3,"name":"a","version":"1","theme":{}}')).toThrow('theme');
    expect(() => parseManifest('{"manifest_version":1,"name":"a","version":"1"}')).toThrow('không hỗ trợ');
    expect(() => parseManifest('{')).toThrow('hỏng');
  });
  it('nói quyền bằng lời, tính cả mã chèn vào trang', () => {
    expect(permissionsOf(manifest({ content_scripts: [{ matches: ['https://*/*'] }] }))[0]).toContain('mọi website');
    expect(permissionsOf(manifest({ host_permissions: ['https://*.vatican.va/*'], permissions: ['cookies', 'storage'] }))).toEqual([
      'Đọc và thay đổi dữ liệu của bạn trên vatican.va', expect.stringContaining('cookie')
    ]);
    expect(permissionsOf(manifest({ permissions: ['storage', 'alarms'] }))).toEqual([]);
  });
  it('nêu phần không chạy được', () => {
    expect(limitsOf(manifest({ permissions: ['sidePanel', 'identity'] }), true)[0]).toContain('thanh bên');
    expect(limitsOf(manifest({ background: { service_worker: 'a.js' } }), true)).toEqual([]);
    expect(limitsOf(manifest({ background: { service_worker: 'a.js' } }), false)).toHaveLength(1);
    expect(limitsOf(manifest({ permissions: ['activeTab', 'scripting'] }), true)).toHaveLength(1);
    expect(limitsOf(manifest({ permissions: ['activeTab'], host_permissions: ['https://a.vn/*'] }), true)).toEqual([]);
    expect(filtersNetwork(manifest({ permissions: ['declarativeNetRequest'] }))).toBe(true);
  });
  it('tên theo ngôn ngữ và hình đủ lớn', () => {
    const read = (p: string): string | null => (p === '_locales/en/messages.json' ? '{"appName":{"message":"Tên thật"}}' : null);
    expect(localize(manifest({ default_locale: 'en' }), '__MSG_appname__', read)).toBe('Tên thật');
    expect(iconPath(manifest({ icons: { '16': 'a', '48': 'b', '128': 'c' } }))).toBe('b');
  });
});

describe('quyền tự kiểm tra', () => {
  it('so khớp website', () => {
    expect(matchesHost('*://*.a.vn/*', 'https://x.a.vn/1')).toBe(true);
    expect(matchesHost('*://*.a.vn/*', 'https://a.vn/')).toBe(true);
    expect(matchesHost('*://*.a.vn/*', 'https://xa.vn/')).toBe(false);
    expect(matchesHost('https://a.vn/*', 'http://a.vn/')).toBe(false);
    expect(matchesHost('<all_urls>', 'webcrm://settings/')).toBe(false);
  });
  it('mã chèn vào trang không cho phép phần nền đọc cookie của trang', () => {
    expect(mayAccess(manifest({ content_scripts: [{ matches: ['<all_urls>'] }] }), 'https://a.vn/')).toBe(false);
    expect(hasApi(manifest(), 'cookies.getAll')).toBe(false);
    expect(hasApi(manifest({ permissions: ['cookies'] }), 'cookies.getAll')).toBe(true);
    expect(hasApi(manifest(), 'tabs.query')).toBe(true);
  });
  it('che địa chỉ tab, chỉ hé cho tab vừa bấm', () => {
    const tab = { id: 1, url: 'https://a.vn/', title: 'Kín' };
    expect(visibleTab(manifest(), tab, false)).toEqual({ id: 1 });
    expect(visibleTab(manifest(), tab, true)).toEqual(tab);
    expect(visibleTab(manifest({ permissions: ['tabs'] }), tab, false)).toEqual(tab);
  });
  it('không mở file trên máy hay trang nội bộ', () => {
    const id = 'a'.repeat(32);
    for (const bad of ['file:///etc/passwd', 'webcrm://settings/', 'javascript:1', `chrome-extension://${'b'.repeat(32)}/x.html`]) expect(openableUrl(id, bad), bad).toBe(false);
    for (const good of ['https://a.vn/', 'trang.html', '/trang.html', `chrome-extension://${id}/x.html`]) expect(openableUrl(id, good), good).toBe(true);
  });
  it('website không tự mở trang của tiện ích', () => {
    const page = `chrome-extension://${'a'.repeat(32)}/x.html`;
    expect(decideNavigation('https://a.vn/', page, true)).toBe('block');
    expect(decideNavigation(`chrome-extension://${'b'.repeat(32)}/`, page, true)).toBe('block');
    expect(decideNavigation(`chrome-extension://${'a'.repeat(32)}/y.html`, page, true)).toBe('allow');
    expect(decideNavigation('https://a.vn/', page, false)).toBe('allow');
  });
});

it('nhận liên kết của Chrome Web Store', () => {
  const id = 'cjpalhdlnbpafiamejdnhcphjbkeiagm';
  expect(storeId(`https://chromewebstore.google.com/detail/ublock-origin/${id}?hl=vi`)).toBe(id);
  expect(storeId(`https://chromewebstore.google.com/detail/${id}`)).toBe(id);
  expect(storeId(`https://chrome.google.com/webstore/detail/x/${id}/reviews`)).toBe(id);
  expect(storeId(id)).toBe(id);
  expect(storeId(`https://xau.vn/detail/x/${id}`)).toBeNull();
  expect(storeId(`http://chromewebstore.google.com/detail/${id}`)).toBeNull();
});
