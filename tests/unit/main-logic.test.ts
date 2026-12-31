import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { asEngineInput, asInsets, asOneOf, asString } from '../../electron/main/ipc/validate';
import { WebCrmData } from '../../electron/database';
import { SqliteProfileData } from '../../electron/main/sqlite-data';
import { decideNavigation, httpFallback, resolveTarget } from '../../electron/main/navigation-manager';
import { toSitePermissions, webOrigin } from '../../electron/main/permission-manager';
import { nextZoom, safeFileName } from '../../electron/main/page-tools';
import { parsePreference } from '../../shared/settings';
import { matchShortcut } from '../../electron/main/shortcuts';
import { isPdfContent } from '../../electron/main/pdf-viewer';
import { parseOpenSearch } from '../../electron/main/suggestions';

const key = (k: string, code: string, mods: Partial<Record<'control' | 'meta' | 'shift' | 'alt', boolean>>) => ({
  type: 'keyDown' as const, key: k, code, control: false, meta: false, shift: false, alt: false, ...mods
});

describe('phím tắt theo hệ máy', () => {
  it('Ctrl trên Windows, Cmd trên macOS', () => {
    expect(matchShortcut(key('t', 'KeyT', { control: true }), 'win32')).toEqual({ type: 'new-tab' });
    expect(matchShortcut(key('t', 'KeyT', { meta: true }), 'darwin')).toEqual({ type: 'new-tab' });
    expect(matchShortcut(key('t', 'KeyT', { control: true }), 'darwin')).toBeNull();
    expect(matchShortcut(key('t', 'KeyT', { meta: true }), 'win32')).toBeNull();
    expect(matchShortcut(key('o', 'KeyO', { control: true }), 'win32')).toEqual({ type: 'open-pdf' });
  });
  it('Ctrl+Tab trên cả hai hệ máy', () => {
    for (const os of ['win32', 'darwin'] as const) {
      expect(matchShortcut(key('Tab', 'Tab', { control: true }), os)).toEqual({ type: 'next-tab' });
      expect(matchShortcut(key('Tab', 'Tab', { control: true, shift: true }), os)).toEqual({ type: 'previous-tab' });
    }
  });
  it('cửa sổ riêng tư và xóa dữ liệu', () => {
    const both = { control: true, shift: true };
    expect(matchShortcut(key('N', 'KeyN', both), 'win32')).toEqual({ type: 'new-private-window' });
    expect(matchShortcut(key('n', 'KeyN', { control: true }), 'win32')).toEqual({ type: 'new-window' });
    expect(matchShortcut(key('Delete', 'Delete', both), 'win32')).toEqual({ type: 'open-clear-data' });
    expect(matchShortcut(key('Backspace', 'Backspace', { meta: true, shift: true }), 'darwin')).toEqual({ type: 'open-clear-data' });
  });
  it('AltGr (Ctrl+Alt) không kích hoạt phím tắt', () => {
    expect(matchShortcut(key('t', 'KeyT', { control: true, alt: true }), 'win32')).toBeNull();
  });
});

describe('công cụ trang và cài đặt', () => {
  it('các nấc thu phóng', () => {
    expect([nextZoom(100, 'in'), nextZoom(100, 'out'), nextZoom(105, 'in'), nextZoom(500, 'in'), nextZoom(25, 'out')]).toEqual([110, 90, 110, 500, 25]);
  });
  it('tên file PDF dùng được trên Windows', () => {
    expect(safeFileName('Kinh: Lạy/Cha? "bản 1".')).toBe('Kinh Lạy Cha bản 1');
    expect([safeFileName('...'), safeFileName('CON'), safeFileName('')]).toEqual(['trang-web', 'trang-web', 'trang-web']);
  });
  it('chỉ nhận giá trị cài đặt hợp lệ', () => {
    expect(parsePreference('appearance.theme', 'dark')).toBe('dark');
    expect(parsePreference('appearance.theme', 'x')).toBeUndefined();
    expect(parsePreference('sidebar.show', 1)).toBeUndefined();
    expect(parsePreference('general.homepage', ' vatican.va ')).toBe('https://vatican.va/');
    expect(parsePreference('general.homepage', 'webcrm://settings')).toBeUndefined();
  });
  it('phím tắt của Windows và macOS', () => {
    const type = (k: string, code: string, mods: object, os: NodeJS.Platform) => matchShortcut(key(k, code, mods), os)?.type;
    expect(type('F11', 'F11', {}, 'win32')).toBe('toggle-fullscreen');
    expect(type('f', 'KeyF', { meta: true, control: true }, 'darwin')).toBe('toggle-fullscreen');
    expect(type('+', 'Equal', { control: true, shift: true }, 'win32')).toBe('zoom-in');
    expect(type('0', 'Digit0', { meta: true }, 'darwin')).toBe('zoom-reset');
    expect(type('ˆ', 'KeyI', { meta: true, alt: true }, 'darwin')).toBe('toggle-dev-tools');
    expect(type('f', 'KeyF', { meta: true }, 'darwin')).toBe('open-find');
  });
});

describe('quyền website', () => {
  it('tách camera và micrô; quyền lạ không được hỗ trợ', () => {
    expect(toSitePermissions('media', ['video', 'audio'])).toEqual(['camera', 'microphone']);
    expect(toSitePermissions('media', [])).toBeNull();
    expect(toSitePermissions('midiSysex')).toEqual(['midi']);
    for (const p of ['display-capture', 'openExternal', 'hid', 'usb', 'unknown']) expect(toSitePermissions(p)).toBeNull();
  });
  it('chỉ trang http(s) mới có thể được cấp quyền', () => {
    expect(webOrigin('https://a.vn:8443/x?y')).toBe('https://a.vn:8443');
    for (const url of ['', 'file:///a', 'data:text/html,x', 'webcrm://newtab/', 'about:blank']) expect(webOrigin(url)).toBeNull();
  });
});

describe('chính sách điều hướng', () => {
  const allowed = (from: string, to: string, main = true) => decideNavigation(from, to, main);
  it('chặn website mở trang nội bộ, file và giao thức lạ', () => {
    for (const to of ['webcrm://newtab/', 'webcrm://ui/index.html', 'webcrm://newtab/go?q=x', 'file:///etc/passwd', 'mailto:a@b.c', 'javascript:1', 'ms-settings:x']) {
      expect(allowed('https://a.vn/', to)).toBe('block');
    }
  });
  it('cho phép web thường', () => {
    expect(allowed('https://a.vn/', 'http://b.vn/')).toBe('allow');
    expect(allowed('https://a.vn/', 'data:text/html,x', false)).toBe('allow');
  });
  it('chỉ lùi về http khi lỗi kết nối, không khi lỗi chứng chỉ', () => {
    expect(httpFallback('https://a.vn/x', -102)).toBe('http://a.vn/x');
    expect(httpFallback('https://a.vn/x', -202)).toBeNull();
    expect(httpFallback('https://a.vn/x', -105)).toBeNull();
  });
});

describe('công cụ tìm kiếm', () => {
  it('đổi mặc định, thêm, xóa', () => {
    const data = new SqliteProfileData(WebCrmData.open(join(mkdtempSync(join(tmpdir(), 'webcrm-')), 'a.db')).forProfile('default'));
    expect(resolveTarget('lễ tro', data)?.url).toBe('https://www.google.com/search?q=l%E1%BB%85%20tro');
    data.saveEngine({ name: 'W', searchUrl: 'https://w.vn/?s=%s' });
    const id = data.listEngines().engines.at(-1)!.id;
    data.setDefaultEngine(id);
    expect(resolveTarget('a', data)?.url).toBe('https://w.vn/?s=a');
    data.removeEngine(id);
    expect(data.listEngines().engines[0]).toMatchObject({ name: 'Google', id: data.listEngines().defaultId });
  });
});

describe('xác thực IPC', () => {
  it('từ chối dữ liệu sai', () => {
    expect(() => asOneOf('eval', ['back'])).toThrow();
    expect(() => asString({}, 5)).toThrow();
    expect(() => asString('123456', 5)).toThrow();
    expect(() => asInsets({ top: -1, left: 0, right: 0, bottom: 0 })).toThrow();
    expect(() => asInsets({ top: NaN, left: 0, right: 0, bottom: 0 })).toThrow();
    expect(() => asEngineInput({ name: 'x', searchUrl: 'javascript:%s' })).toThrow();
  });
  it('chỉ trình đọc PDF được nạp nội dung của chính nó', () => {
    const viewer = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';
    expect(isPdfContent(`${viewer}index.html`, `${viewer}88d055ab`)).toBe(true);
    expect(isPdfContent('https://web.vn/', `${viewer}index.html`)).toBe(false);
    expect(isPdfContent(`${viewer}index.html`, 'chrome-extension://khac/a.html')).toBe(false);
    expect(isPdfContent(undefined, `${viewer}index.html`)).toBe(false);
  });
  it('đọc gợi ý OpenSearch an toàn', () => {
    expect(parseOpenSearch(['a', ['b', 3, '']])).toEqual(['b']);
    expect(parseOpenSearch({ x: 1 })).toEqual([]);
  });
});
