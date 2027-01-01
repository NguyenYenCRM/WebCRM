import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { sentences, speechLang } from '../../src/components/reader/use-read-aloud';
import { parseBookmarkHtml } from '../../electron/database/bookmark-html';

vi.mock('electron', () => ({ app: {}, shell: {} }));
const { chromeBookmarksToHtml, findBrowsers } = await import('../../electron/main/tools/import-browsers');
const { parsePeople } = await import('../../electron/main/tools/autofill');
const { toReaderPage } = await import('../../electron/main/tools/reader');
const { urlFromArguments } = await import('../../electron/main/tools/default-browser');
const { openWithFirst, otherBrowsers } = await import('../../electron/main/tools/other-browser');

describe('chuyển dấu trang từ trình duyệt khác', () => {
  const link = (name: string, url: string) => ({ type: 'url', name, url, date_added: '13350000000000000' });
  const file = { roots: {
    bookmark_bar: { type: 'folder', name: 'Bar', children: [link('A & "B"', 'https://a.vn/?x=1&y=2'), { type: 'folder', name: '<Con>', children: [link('C', 'https://c.vn/')] }] },
    other: { type: 'folder', name: 'Other', children: [link('D', 'https://d.vn/')] }
  } };
  it('giữ thanh dấu trang, thư mục, tên có ký tự lạ và ngày', () => {
    const [bar, other] = parseBookmarkHtml(chromeBookmarksToHtml(file));
    expect(bar).toMatchObject({ isToolbar: true, children: [{ title: 'A & "B"', url: 'https://a.vn/?x=1&y=2', createdAt: 1705526400000 }, { title: '<Con>', children: [{ title: 'C' }] }] });
    expect(other).toMatchObject({ type: 'link', title: 'D' });
    expect(() => chromeBookmarksToHtml({})).toThrow('Không đọc được');
  });
  it('tìm thấy từng hồ sơ của Cốc Cốc và Chrome', () => {
    const base = mkdtempSync(join(tmpdir(), 'webcrm-trinh-duyet-'));
    for (const p of ['CocCoc/Browser/Default', 'Google/Chrome/Default', 'Google/Chrome/Profile 2', 'Google/Chrome/Crashpad']) {
      mkdirSync(join(base, p), { recursive: true });
      writeFileSync(join(base, p, 'Bookmarks'), '{}');
    }
    writeFileSync(join(base, 'Google/Chrome/Local State'), JSON.stringify({ profile: { info_cache: { 'Profile 2': { name: 'Công việc', user_name: 'binh@example.com' } } } }));
    writeFileSync(join(base, 'Google/Chrome/Default/AccountBookmarks'), '{}');
    writeFileSync(join(base, 'Google/Chrome/Default/Preferences'), JSON.stringify({ account_info: [{ email: 'An@Example.com', gaia: '123' }, { email: 'chung@example.com', gaia: '../Local State' }, null, {}] }));
    mkdirSync(join(base, 'Google/Chrome/Accounts/Avatar Images'), { recursive: true });
    for (const file of ['Accounts/Avatar Images/123', 'Default/Google Profile Picture.png', 'Profile 2/Google Profile Picture.png']) writeFileSync(join(base, 'Google/Chrome', file), '');
    const found = findBrowsers(base, 'darwin');
    // Hồ sơ có hai tài khoản mà không rõ ai là chính thì không đoán ảnh chung là của ai.
    expect(found.map((b) => b.photos)).toEqual([[], [{ email: 'an@example.com', file: join(base, 'Google/Chrome/Accounts/Avatar Images/123') }],
      [{ email: 'binh@example.com', file: join(base, 'Google/Chrome/Profile 2/Google Profile Picture.png') }]]);
    expect(found.map((b) => b.label)).toEqual(['Cốc Cốc', 'Google Chrome (Default)', 'Google Chrome (Công việc)']);
    expect(found.map((b) => b.emails)).toEqual([[], ['an@example.com', 'chung@example.com'], ['binh@example.com']]);
    expect(found.map((b) => b.files.length)).toEqual([1, 2, 1]);
  });
});

describe('thông tin điền sẵn', () => {
  it('bỏ người trống, cắt khoảng trắng, từ chối dữ liệu sai', () => {
    expect(parsePeople([{ id: 'a', name: '  An ' }, { id: 'b', name: ' ' }])).toMatchObject([{ id: 'a', name: 'An', phone: '' }]);
    expect(() => parsePeople([{ name: 'x'.repeat(201) }])).toThrow();
    expect(() => parsePeople('x')).toThrow();
  });
});

describe('chế độ đọc', () => {
  it('chỉ nhận chữ và địa chỉ http(s), kể cả khi trang trả về dữ liệu lạ', () => {
    const long = 'Bài viết dài. '.repeat(30);
    const page = toReaderPage({ title: 'T', blocks: [
      { type: 'text', runs: [{ text: long, href: 'javascript:alert(1)' }, { text: 'liên kết', href: 'https://a.vn/' }, 5, { text: 7 }] },
      { type: 'image', src: 'file:///etc/passwd' }, { type: 'image', src: 'https://a.vn/a.png', alt: 'ảnh' }, { type: 'script', text: 'x' }, null
    ] })!;
    expect(page.article.blocks).toEqual([{ type: 'text', runs: [{ text: long }, { text: 'liên kết', href: 'https://a.vn/' }] }, { type: 'image', alt: 'ảnh' }]);
    expect([...page.images]).toEqual([[1, 'https://a.vn/a.png']]);
    expect(toReaderPage(null)).toBeNull();
    expect(toReaderPage({ blocks: [] })).toBeNull();
  });
  it('tách câu và nhận ra tiếng Việt dù trang khai tiếng Anh', () => {
    expect(sentences('Một câu. Hai câu? “Ba!” ...')).toEqual(['Một câu.', 'Hai câu?', '“Ba!”']);
    expect(speechLang('Thiên Chúa là tình yêu, ai ở lại trong tình yêu thì ở lại trong Thiên Chúa', 'en-US')).toBe('vi');
    expect(speechLang('God is love', 'en-US')).toBe('en');
  });
});

it('chỉ nhận địa chỉ web từ dòng lệnh', () => {
  expect(urlFromArguments(['webcrm', '--flag', 'https://a.vn/x'])).toBe('https://a.vn/x');
  expect(urlFromArguments(['webcrm', 'file:///etc/passwd', 'javascript:1'])).toBeNull();
});

describe('mở trang đăng nhập khi WebCRM là trình duyệt mặc định', () => {
  it('chọn trình duyệt khác, cái dùng gần nhất đứng trước, không bao giờ là WebCRM', () => {
    const win = otherBrowsers(['Microsoft Edge'], 'win32', { ProgramFiles: 'C:\\P', 'ProgramFiles(x86)': 'C:\\P86', LOCALAPPDATA: 'C:\\L' });
    expect(win.slice(0, 2).map((c) => c.program)).toEqual(['C:\\P\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\P86\\Microsoft\\Edge\\Application\\msedge.exe']);
    const mac = otherBrowsers(['Cốc Cốc', 'Microsoft Edge'], 'darwin', {}).map((c) => c.args[1]);
    expect([mac[0], mac[1], mac.at(-1)]).toEqual(['CocCoc', 'Microsoft Edge', 'Safari']);
    expect(otherBrowsers([], 'linux', {}).map((c) => c.program)).toContain('firefox');
  });
  it('bỏ qua trình duyệt máy không có, báo rõ khi không có cái nào', async () => {
    const out = join(mkdtempSync(join(tmpdir(), 'webcrm-mo-')), 'da-mo');
    const missing = { program: join(tmpdir(), 'khong-co-trinh-duyet'), args: [] };
    const real = { program: process.execPath, args: ['-e', `require('node:fs').writeFileSync(${JSON.stringify(out)}, process.argv[1])`] };
    await openWithFirst([missing, real], 'https://a.vn/?x=1&y=2');
    await vi.waitFor(() => expect(existsSync(out) && readFileSync(out, 'utf8')).toBe('https://a.vn/?x=1&y=2'), 5000);
    await expect(openWithFirst([missing], 'https://a.vn/')).rejects.toThrow('chưa có trình duyệt nào khác');
  });
});
