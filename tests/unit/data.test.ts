import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { historyCsv } from '../../electron/main/history-csv';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataError, WebCrmData, type ProfileStore } from '../../electron/database';
import { Database } from '../../electron/database/db';
import { migrations } from '../../electron/database/migrations';

let dir: string;
let file: string;
let data: WebCrmData;
let me: ProfileStore;
let clock: number;

const code = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    if (error instanceof DataError) return error.code;
    throw error;
  }
  return 'NO_ERROR';
};
const open = () => WebCrmData.open(file, { now: () => clock });
const titles = (folderId: number) => me.bookmarks.children(folderId).map((node) => node.title);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'webcrm-'));
  file = join(dir, 'webcrm.db');
  clock = new Date(2026, 11, 30, 9, 0).getTime();
  data = open();
  me = data.forProfile('default');
});
afterEach(() => {
  data.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('dấu trang', () => {
  it('thêm, sửa, xóa và còn nguyên sau khi mở lại', () => {
    const a = me.bookmarks.add({ url: 'https://vnexpress.net', title: 'VnExpress' });
    const b = me.bookmarks.add({ url: 'https://tuoitre.vn' });
    expect(b.title).toBe('https://tuoitre.vn/');
    me.bookmarks.update(a.id, { title: 'Báo mới', url: 'https://example.com/a' });
    me.bookmarks.delete(b);
    data.close();
    data = open();
    me = data.forProfile('default');
    expect(me.bookmarks.children(me.bookmarks.root('bar').id)).toMatchObject([
      { title: 'Báo mới', url: 'https://example.com/a' },
    ]);
  });

  it('sắp xếp và di chuyển, thư mục xen kẽ với dấu trang', () => {
    const bar = me.bookmarks.root('bar').id;
    const a = me.bookmarks.add({ url: 'https://a.vn', title: 'A' });
    const folder = me.bookmarks.createFolder({ title: 'Thư mục' });
    const b = me.bookmarks.add({ url: 'https://b.vn', title: 'B' });
    expect(titles(bar)).toEqual(['A', 'Thư mục', 'B']);
    me.bookmarks.move(b, bar, 0);
    expect(titles(bar)).toEqual(['B', 'A', 'Thư mục']);
    me.bookmarks.move(a, folder.id);
    expect(titles(bar)).toEqual(['B', 'Thư mục']);
    expect(titles(folder.id)).toEqual(['A']);
    me.bookmarks.add({ url: 'https://c.vn', title: 'Ánh', index: 0 });
    me.bookmarks.sortByTitle(bar);
    expect(titles(bar)).toEqual(['Thư mục', 'Ánh', 'B']);
  });

  it('không cho tạo vòng lặp hoặc sửa thư mục gốc; xóa thư mục xóa cả bên trong', () => {
    const outer = me.bookmarks.createFolder({ title: 'Ngoài' });
    const inner = me.bookmarks.createFolder({ title: 'Trong', parentId: outer.id });
    const mark = me.bookmarks.add({ url: 'https://a.vn', folderId: inner.id });
    expect(code(() => me.bookmarks.move(outer, inner.id))).toBe('CONFLICT');
    expect(code(() => me.bookmarks.delete(me.bookmarks.root('bar')))).toBe('CONFLICT');
    me.bookmarks.delete(outer);
    expect(code(() => me.bookmarks.get(mark.id))).toBe('NOT_FOUND');
  });

  it('tìm không cần dấu, và % hay _ chỉ là ký tự thường', () => {
    me.bookmarks.add({ url: 'https://a.vn', title: 'Đọc báo Tiếng Việt' });
    me.bookmarks.add({ url: 'https://b.vn', title: 'Giảm 50%' });
    expect(me.bookmarks.search('viet DOC').map((b) => b.url)).toEqual(['https://a.vn/']);
    expect(me.bookmarks.search('50%')).toHaveLength(1);
    expect(me.bookmarks.search('_')).toHaveLength(0);
    expect(me.bookmarks.findByUrl('https://a.vn')).toHaveLength(1);
  });

  it('từ chối javascript: và không giữ mật khẩu trong địa chỉ', () => {
    expect(code(() => me.bookmarks.add({ url: 'javascript:alert(1)' }))).toBe('VALIDATION');
    expect(me.bookmarks.add({ url: 'https://u:matkhau@a.vn/' }).url).toBe('https://a.vn/');
  });
});

describe('nhập và xuất HTML', () => {
  const chrome = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1700000000" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://a.vn/?x=1&amp;y=2" ADD_DATE="1700000001" ICON="data:image/png;base64,AAAA">T&#7913; &quot;A&quot; &lt;b&gt;</A>
        <DT><H3>Công việc</H3>
        <DL><p>
            <DT><A HREF="https://b.vn/">B</A>
            <DT><A HREF="javascript:void(0)">Bookmarklet</A>
        </DL><p>
        <DT><A HREF="https://c.vn/">C</A>
    </DL><p>
    <DT><A HREF="https://d.vn/">D</A>
    <DD>Mô tả
</DL><p>`;

  it('đọc file kiểu Chrome, giữ cây thư mục, thứ tự, ngày và ký tự đặc biệt', () => {
    expect(me.importBookmarks(chrome)).toEqual({ bookmarks: 4, folders: 1, duplicates: 0, unsupported: 1 });
    const bar = me.bookmarks.children(me.bookmarks.root('bar').id);
    expect(bar).toMatchObject([
      { title: 'Tứ "A" <b>', url: 'https://a.vn/?x=1&y=2', createdAt: 1700000001000, faviconUrl: 'data:image/png;base64,AAAA' },
      { title: 'Công việc' },
      { title: 'C' },
    ]);
    expect(titles(me.bookmarks.root('other').id)).toEqual(['D']);
  });

  it('xuất rồi nhập vào hồ sơ khác cho cây giống hệt; nhập lại không tạo bản trùng', () => {
    me.importBookmarks(chrome);
    const html = me.exportBookmarks();
    const other = data.forProfile(data.profiles.create({ name: 'Công việc' }).id);
    other.importBookmarks(html);
    expect(other.exportBookmarks().replace(/ADD_DATE="\d+"/g, '')).toBe(html.replace(/ADD_DATE="\d+"/g, ''));
    expect(other.importBookmarks(html)).toMatchObject({ bookmarks: 0, folders: 0, duplicates: 4 });
  });

  it('từ chối file không phải dấu trang', () => {
    expect(code(() => me.importBookmarks('<html>xin chào</html>'))).toBe('VALIDATION');
  });
});

describe('lịch sử', () => {
  const day = 86_400_000;
  const visit = (url: string, title: string, ago = 0) =>
    me.history.record({ url, title, visitedAt: clock - ago })!;

  it('ghi, nhóm theo ngày, phân trang và cập nhật tiêu đề', () => {
    const id = visit('https://a.vn/', '');
    visit('https://b.vn/', 'B', day);
    visit('https://c.vn/', 'C', day);
    me.history.updateVisit(id, { title: 'Trang A' });
    expect(me.history.listByDay().map((d) => [d.day, d.entries.map((e) => e.title)])).toEqual([
      ['2026-12-30', ['Trang A']],
      ['2026-12-29', ['C', 'B']],
    ]);
    const first = me.history.list({ limit: 2 });
    expect(me.history.list({ limit: 2, after: first[1]! }).map((e) => e.title)).toEqual(['B']);
  });

  it('tìm kiếm và gợi ý gộp theo địa chỉ', () => {
    visit('https://a.vn/', 'Tin cũ', day);
    visit('https://a.vn/', 'Tin mới');
    visit('https://b.vn/', 'Tin khác');
    expect(me.history.list({ text: 'tin moi' })).toHaveLength(1);
    expect(me.history.suggest('tin')).toMatchObject([
      { url: 'https://a.vn/', title: 'Tin mới', visitCount: 2 },
      { url: 'https://b.vn/' },
    ]);
  });

  it('xóa từng mục, theo khoảng, theo website, toàn bộ', () => {
    const id = visit('https://a.vn/1', 'a1');
    visit('https://www.a.vn/2', 'a2');
    visit('https://notа.example/', 'khác');
    visit('https://xa.vn/', 'xa');
    visit('https://b.vn/', 'b', 3 * day);
    expect(me.history.delete(id)).toBe(1);
    expect(me.history.deleteRange(clock - 4 * day, clock - 2 * day)).toBe(1);
    expect(me.history.deleteSite('https://www.a.vn/bat-ky')).toBe(1);
    expect(me.history.list().map((e) => e.title)).toEqual(['xa', 'khác']);
    expect(me.history.clear()).toBe(2);
    expect(me.history.list()).toEqual([]);
  });

  it('biểu tượng website mất theo lịch sử; cửa sổ riêng tư không ghi', () => {
    const icon = 'data:image/png;base64,AAAA';
    me.history.record({ url: 'https://a.vn/1' });
    me.history.record({ url: 'https://b.vn/1' });
    me.siteIcons.set('a.vn', icon);
    me.siteIcons.set('b.vn', icon);
    me.siteIcons.set('b.vn', 'https://b.vn/icon.png'); // Chỉ nhận ảnh dạng data:.
    data.beginPrivate('default').store.siteIcons.set('kin.vn', icon);
    expect([me.siteIcons.get('b.vn'), me.siteIcons.get('kin.vn')]).toEqual([icon, null]);
    me.history.deleteSite('a.vn');
    expect([me.siteIcons.get('a.vn'), me.siteIcons.get('b.vn')]).toEqual([null, icon]);
  });

  it('nội dung đã xóa không còn trong file trên đĩa', () => {
    visit('https://bi-mat-xyz.vn/', 'chuyen-rieng-xyz');
    me.history.clear();
    for (const name of readdirSync(dir)) {
      expect(readFileSync(join(dir, name)).includes('rieng-xyz')).toBe(false);
    }
  });

  it('website đã ẩn: lịch sử còn nguyên, và dấu vết mất theo lịch sử', () => {
    visit('https://an.vn/', 'An');
    visit('https://con.vn/', 'Con');
    me.history.hideSite('an.vn', true);
    me.history.hideSite('con.vn', true);
    expect(me.history.hiddenSites()).toEqual(new Map([['an.vn', clock], ['con.vn', clock]]));
    expect(me.history.list()).toHaveLength(2);
    me.history.hideSite('con.vn', false);
    expect([...me.history.hiddenSites().keys()]).toEqual(['an.vn']);
    me.history.deleteSite('an.vn');
    expect(me.history.hiddenSites().size).toBe(0);
  });

  it('bỏ qua trang nội bộ', () => {
    expect(me.history.record({ url: 'about:blank' })).toBeNull();
    expect(me.history.record({ url: 'webcrm://newtab' })).toBeNull();
  });
});

const download = {
  url: 'https://a.vn/f.zip',
  urlChain: ['https://a.vn/f.zip'],
  fileName: 'f.zip',
  savePath: '/tmp/f.zip',
  mimeType: 'application/zip',
  totalBytes: 100,
  receivedBytes: 0,
  state: 'progressing' as const,
  etag: '"1"',
  lastModified: '',
  startedAt: 1,
};

describe('tải xuống', () => {
  it('thêm, cập nhật, tìm, xóa khỏi danh sách', () => {
    const { id } = me.downloads.add(download);
    expect(code(() => me.downloads.remove(id))).toBe('CONFLICT');
    expect(me.downloads.update(id, { receivedBytes: 100, state: 'completed' })).toMatchObject({ finishedAt: clock });
    expect(me.downloads.list({ text: 'F.ZIP' })).toHaveLength(1);
    me.downloads.remove(id);
    expect(me.downloads.list()).toEqual([]);
  });

  it('mục đang tải dở lúc tắt ngang thành gián đoạn khi mở lại', () => {
    me.downloads.add(download);
    data.close();
    data = open();
    expect(data.forProfile('default').downloads.list()[0]!.state).toBe('interrupted');
  });

  it('không chép nội dung của địa chỉ data:', () => {
    const saved = me.downloads.add({ ...download, url: 'data:text/plain;base64,QUJD', urlChain: [] });
    expect(saved.url).toBe('data:text/plain;base64,');
  });
});

describe('phiên và tab đã đóng', () => {
  const windows = [
    { activeTab: 1, tabs: [{ url: 'https://a.vn/', pinned: true }, { url: 'https://b.vn/', title: 'B' }] },
  ];

  it('khôi phục sau khi tắt ngang và sau khi thoát bình thường', () => {
    expect(me.sessions.begin()).toBeNull();
    me.sessions.save(windows);
    expect(me.sessions.begin()).toMatchObject({
      cleanExit: false,
      tabCount: 2,
      windows: [{ activeTab: 1, tabs: [{ pinned: true }, { title: 'B' }] }],
    });
    me.sessions.save(windows, { cleanExit: true });
    expect(me.sessions.begin()).toMatchObject({ cleanExit: true });
  });

  it('mở lên rồi tắt ngay không làm mất phiên cũ', () => {
    me.sessions.begin();
    me.sessions.save(windows);
    me.sessions.begin();
    expect(me.sessions.begin()).toMatchObject({ tabCount: 2 });
  });

  it('tab lỗi bị bỏ qua, tab đang chọn vẫn đúng', () => {
    me.sessions.begin();
    me.sessions.save([{ activeTab: 2, tabs: [{ url: 'https://a.vn' }, { url: 'hỏng' }, { url: 'https://c.vn' }] }]);
    expect(me.sessions.begin()!.windows[0]).toMatchObject({ activeTab: 1, tabs: [{}, { url: 'https://c.vn/' }] });
  });

  it('lấy lại tab vừa đóng theo thứ tự ngược, giữ Back/Forward, tối đa 50', () => {
    expect(me.sessions.pushClosedTab({ url: 'about:blank' })).toBeNull();
    for (let i = 0; i < 55; i += 1) me.sessions.pushClosedTab({ url: `https://a.vn/${i}` });
    me.sessions.pushClosedTab(
      { url: 'https://b.vn/2', entries: [{ url: 'https://b.vn/1', title: '1' }, { url: 'https://b.vn/2', title: '2' }], activeEntry: 1 },
      { windowId: 7, index: 3 },
    );
    expect(me.sessions.closedTabs()).toHaveLength(50);
    expect(me.sessions.popClosedTab()).toMatchObject({ tabIndex: 3, windowId: '7', tab: { activeEntry: 1, entries: [{}, {}] } });
    expect(me.sessions.popClosedTab()!.tab.url).toBe('https://a.vn/54');
  });
});

describe('quyền, công cụ tìm kiếm, lối tắt, cài đặt', () => {
  it('quyền mặc định là hỏi, lưu theo từng website', () => {
    expect(me.permissions.get('https://a.vn/x', 'camera')).toBe('ask');
    me.permissions.set('https://a.vn/x', 'camera', 'allow');
    me.permissions.set('https://a.vn', 'popups', 'deny');
    expect(me.permissions.get('https://a.vn/y', 'camera')).toBe('allow');
    expect(me.permissions.get('http://a.vn', 'camera')).toBe('ask');
    me.permissions.set('https://a.vn', 'camera', 'ask');
    expect(me.permissions.list()).toMatchObject([{ permission: 'popups', decision: 'deny' }]);
    expect(me.permissions.reset('https://a.vn')).toBe(1);
  });

  it('công cụ tìm kiếm: thêm, sửa, đổi mặc định, xóa', () => {
    const engines = me.searchEngines;
    expect(engines.list().map((e) => e.name)).toEqual(['Google', 'Bing', 'DuckDuckGo', 'Yahoo']);
    const own = engines.add({ name: 'Cốc Cốc', searchUrl: 'https://coccoc.com/search?query=%s' });
    engines.setDefault(own.id);
    expect(engines.searchUrl('giá $& 1+1')).toBe('https://coccoc.com/search?query=gi%C3%A1%20%24%26%201%2B1');
    engines.update(own.id, { name: 'CC' });
    expect(code(() => engines.add({ name: 'google', searchUrl: 'https://x.vn/%s' }))).toBe('CONFLICT');
    expect(code(() => engines.add({ name: 'X', searchUrl: 'https://x.vn/' }))).toBe('VALIDATION');
    expect(code(() => engines.add({ name: 'X', searchUrl: 'https://%s.x.vn/' }))).toBe('VALIDATION');
    expect(code(() => engines.add({ name: 'X', searchUrl: 'javascript:%s' }))).toBe('VALIDATION');
    engines.delete(own.id);
    expect(engines.default().name).toBe('Google');
    engines.list().slice(1).forEach((e) => engines.delete(e.id));
    expect(code(() => engines.delete(engines.default().id))).toBe('CONFLICT');
  });

  it('lối tắt: thêm, sửa, xếp lại, xóa', () => {
    const a = me.shortcuts.add({ url: 'https://a.vn', title: 'A' });
    const b = me.shortcuts.add({ url: 'https://b.vn' });
    expect(b.title).toBe('b.vn');
    expect(code(() => me.shortcuts.add({ url: 'https://a.vn/' }))).toBe('CONFLICT');
    me.shortcuts.reorder([b.id, a.id]);
    me.shortcuts.update(a.id, { title: 'AA' });
    expect(me.shortcuts.list().map((s) => s.title)).toEqual(['b.vn', 'AA']);
    me.shortcuts.delete(b.id);
    expect(me.shortcuts.list()).toHaveLength(1);
  });

  it('cài đặt có mặc định và kiểm tra kiểu', () => {
    expect(me.settings.get('downloads.askBeforeSave')).toBe(false);
    me.settings.set('downloads.askBeforeSave', true);
    me.settings.set('appearance.theme', 'dark');
    expect(me.settings.all()).toMatchObject({ 'downloads.askBeforeSave': true, 'appearance.theme': 'dark' });
    expect(code(() => me.settings.set('downloads.askBeforeSave', 'có' as never))).toBe('VALIDATION');
    me.settings.reset('downloads.askBeforeSave');
    expect(me.settings.get('downloads.askBeforeSave')).toBe(false);
  });
});

describe('hồ sơ và ẩn danh', () => {
  it('hồ sơ không thấy và không sửa được dữ liệu của nhau', () => {
    const work = data.forProfile(data.profiles.create({ name: 'Công việc' }).id);
    const mark = me.bookmarks.add({ url: 'https://a.vn' });
    const visitId = me.history.record({ url: 'https://a.vn' })!;
    expect(work.bookmarks.search('a.vn')).toEqual([]);
    expect(work.history.list()).toEqual([]);
    expect(code(() => work.bookmarks.update(mark.id, { title: 'x' }))).toBe('NOT_FOUND');
    expect(code(() => work.bookmarks.move(mark, work.bookmarks.root('bar').id))).toBe('NOT_FOUND');
    expect(code(() => me.bookmarks.move(mark, work.bookmarks.root('bar').id))).toBe('NOT_FOUND');
    expect(work.history.delete(visitId)).toBe(0);
    data.deleteProfile(work.profileId);
    expect(me.bookmarks.get(mark.id)).toBeTruthy();
    expect(code(() => data.deleteProfile('default'))).toBe('CONFLICT');
    expect(code(() => data.forProfile(work.profileId))).toBe('NOT_FOUND');
  });

  it('ẩn danh không để lại gì trên đĩa ngoài dấu trang người dùng tự thêm', () => {
    me.history.record({ url: 'https://cu.vn', title: 'Cũ' });
    const { store, end } = data.beginPrivate('default');
    expect(store.history.record({ url: 'https://dau-vet-abc.vn' })).toBeNull();
    store.downloads.add({ ...download, url: 'https://dau-vet-abc.vn/f' });
    store.sessions.pushClosedTab({ url: 'https://dau-vet-abc.vn/' });
    store.permissions.set('https://dau-vet-abc.vn', 'camera', 'allow');
    store.bookmarks.add({ url: 'https://giu-lai.vn' });
    expect(store.history.suggest('cu')).toHaveLength(1);
    expect(store.downloads.list()).toHaveLength(1);
    expect(code(() => store.history.clear())).toBe('READONLY');
    end();
    expect(me.history.list()).toHaveLength(1);
    expect(me.downloads.list()).toEqual([]);
    expect(me.bookmarks.findByUrl('https://giu-lai.vn')).toHaveLength(1);
    for (const name of readdirSync(dir)) {
      expect(readFileSync(join(dir, name)).includes('dau-vet-abc')).toBe(false);
    }
  });
});

describe('an toàn dữ liệu', () => {
  it('sao lưu rồi khôi phục', () => {
    me.bookmarks.add({ url: 'https://a.vn', title: 'Trước' });
    const backup = join(dir, 'sao luu.webcrm');
    data.backup(backup);
    me.bookmarks.add({ url: 'https://b.vn', title: 'Sau' });
    const kept = data.restore(backup);
    me = data.forProfile('default');
    expect(titles(me.bookmarks.root('bar').id)).toEqual(['Trước']);
    data.restore(kept);
    me = data.forProfile('default');
    expect(titles(me.bookmarks.root('bar').id)).toEqual(['Trước', 'Sau']);
  });

  it('xuất mọi trang lịch sử ra CSV, không để ô nào thành công thức', () => {
    for (let i = 0; i < 1001; i++) me.history.record({ url: `https://a.vn/${i}`, title: i === 0 ? '=HYPERLINK("x")' : `Trang ${i}`, visitedAt: 1_700_000_000_000 + i });
    const lines = historyCsv((q) => me.history.list(q)).trimEnd().split('\r\n');
    expect(lines).toHaveLength(1002);
    expect(lines[1]).toContain('"Trang 1000","https://a.vn/1000"');
    expect(lines.at(-1)).toContain(`"'=HYPERLINK(""x"")","https://a.vn/0"`);
  });

  it('từ chối file sao lưu lạ và giữ nguyên dữ liệu', () => {
    me.bookmarks.add({ url: 'https://a.vn' });
    const bad = join(dir, 'la.txt');
    writeFileSync(bad, 'không phải sqlite '.repeat(100));
    expect(code(() => data.restore(bad))).toBe('CORRUPT');
    expect(me.bookmarks.search('a.vn')).toHaveLength(1);
  });

  it('file hỏng được giữ lại và ứng dụng vẫn mở được', () => {
    data.close();
    writeFileSync(file, 'hỏng '.repeat(5000));
    data = open();
    expect(readFileSync(data.corruptFileKeptAt!, 'utf8')).toContain('hỏng');
    expect(data.forProfile('default').bookmarks.tree()).toHaveLength(2);
  });

  it('migration mới giữ dữ liệu cũ, có bản sao lưu, và lỗi thì hoàn nguyên', () => {
    me.bookmarks.add({ url: 'https://a.vn' });
    data.close();
    const next = { version: migrations.length + 1, name: 'thử', sql: 'ALTER TABLE bookmarks ADD COLUMN note TEXT' };
    expect(code(() => Database.open(file, [...migrations, { ...next, sql: `${next.sql}; LỖI` }]))).toBe('UNKNOWN');
    const upgraded = Database.open(file, [...migrations, next]);
    expect(upgraded.version).toBe(next.version);
    expect(upgraded.get('SELECT url, note FROM bookmarks')).toEqual({ url: 'https://a.vn/', note: null });
    upgraded.close();
    expect(readdirSync(dir)).toContain(`webcrm.db.before-v${next.version}.bak`);
    // Bản ứng dụng cũ không được đụng vào dữ liệu mới hơn.
    expect(code(open)).toBe('NEWER_VERSION');
    rmSync(file);
    data = open();
  });
});
