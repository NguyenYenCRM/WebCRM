import { readFileSync } from 'node:fs';
import { syncOnce } from '../../shared/sync/engine';
import type { RemoteItem } from '../../shared/sync/merge';
import { FakeAccount } from '../support/fake-supabase.mts';
import { describe, expect, it } from 'vitest';
import { addBookmark, bookmarksOf, exportBookmarks, importBookmarks, link, readLibrary, removeNode, syncStore, updateBookmark, type Library } from '../../mobile/ui/src/library';
import { addVisit, MAX_HISTORY, readHistory, readSaved, renameVisit, search, topSites } from '../../mobile/ui/src/model';

const visit = (url: string, time: number, title = url) => ({ url, title, time });

describe('dữ liệu bản điện thoại', () => {
  it('phiên bản của dự án Xcode khớp với package.json', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    const project = readFileSync('mobile/ios/WebCRM.xcodeproj/project.pbxproj', 'utf8');
    const [a, b, c] = version.split('.').map(Number) as [number, number, number];
    expect(new Set(project.match(/MARKETING_VERSION = [^;]+/g))).toEqual(new Set([`MARKETING_VERSION = ${version}`]));
    expect(new Set(project.match(/CURRENT_PROJECT_VERSION = \d+/g))).toEqual(new Set([`CURRENT_PROJECT_VERSION = ${a * 10000 + b * 100 + c}`]));
  });
  it('file thiếu, hỏng hoặc bị sửa thì dùng giá trị mặc định', () => {
    for (const text of [null, '', '{', '[]', '"x"', '{"tabs":5,"settings":{"zoom":7,"engine":"x"}}']) {
      const saved = readSaved(text);
      expect([saved.tabs, saved.bookmarks, saved.settings.zoom, saved.settings.engine]).toEqual([[], [], 100, 'google']);
    }
    expect(readHistory('[{"url":"javascript:1","time":1},{"url":"https://a.vn/","time":2}]')).toEqual([visit('https://a.vn/', 2, '')]);
  });
  it('xem lại trang vừa xem thì không thêm dòng; tên tới sau được sửa vào dòng đó', () => {
    const first = addVisit(addVisit([], visit('https://a.vn/', 0)), visit('https://b.vn/', 1000));
    expect(addVisit(first, visit('https://a.vn/', 2000)).map((h) => h.url)).toEqual(['https://a.vn/', 'https://b.vn/']);
    expect(addVisit(first, visit('https://a.vn/', 3_600_000))).toHaveLength(3);
    expect(renameVisit(first, 'https://a.vn/', 'Trang A')[1]!.title).toBe('Trang A');
    expect(addVisit(Array.from({ length: MAX_HISTORY }, (_, i) => visit(`https://a.vn/${i}`, 0)), visit('https://moi.vn/', 9e9))).toHaveLength(MAX_HISTORY);
  });
  it('tìm không dấu, khớp mọi từ', () => {
    const items = [visit('https://a.vn/', 0, 'Đức Tin và Lý Trí'), visit('https://b.vn/', 0, 'Đức Mẹ')];
    expect(search(items, 'ly duc')).toEqual([items[0]]);
  });
  it('website hay vào xếp theo số lần, bỏ website đã có lối tắt', () => {
    const history = [visit('https://www.a.vn/1', 3), visit('https://b.vn/1', 2), visit('https://b.vn/2', 1), visit('https://c.vn/', 0)];
    expect(topSites(history, new Set(['c.vn']), 5).map((s) => s.url)).toEqual(['https://b.vn/', 'https://www.a.vn/']);
  });
  it('nhập lại cùng một file dấu trang không tạo bản trùng', () => {
    const html = '<DL><DT><H3>A</H3><DL><DT><H3>B</H3><DL><DT><A HREF="https://a.vn">x</A></DL></DL></DL>';
    const once = importBookmarks(html, []);
    expect(shown(once)).toEqual(['A / B: x']);
    expect(importBookmarks(html, once)).toEqual(once);
    expect(shown(importBookmarks(exportBookmarks(once), []))).toEqual(['A / B: x']);
  });
  it('dấu trang của bản cũ được chuyển sang cây thư mục; file hỏng thì bỏ sổ đồng bộ', () => {
    const old = [{ id: '1', title: 'Một', url: 'https://a.vn/', folder: '' }, { id: '2', title: 'Hai', url: 'https://b.vn/', folder: 'Cha / Con' }, { id: '3', title: 'Ba', url: 'https://c.vn/', folder: 'Cha / Con' }];
    const library = readLibrary(null, old);
    expect(shown(library.nodes)).toEqual([': Một', 'Cha / Con: Hai', 'Cha / Con: Ba']);
    expect(library.nodes.filter((n) => n.kind === 'folder')).toHaveLength(2);
    const linked = link(library, 'tôi');
    expect(readLibrary(JSON.stringify(linked), [])).toEqual(linked);
    const broken = { ...linked, nodes: linked.nodes.filter((n) => n.title !== 'Con') };
    const read = readLibrary(JSON.stringify(broken), []);
    expect([read.sync, shown(read.nodes)]).toEqual([null, [': Một', 'Dấu trang khác: Hai', 'Dấu trang khác: Ba']]);
  });
});

const shown = (nodes: Library['nodes']): string[] => bookmarksOf(nodes).map((b) => `${b.folder}: ${b.title}`);

describe('đồng bộ bản điện thoại', () => {
  class Phone {
    library: Library;
    constructor(readonly server: FakeAccount, old: Parameters<typeof readLibrary>[1] = []) { this.library = link(readLibrary(null, old), 'tôi'); }
    sync = () => syncOnce(syncStore(() => this.library, (l) => { this.library = JSON.parse(JSON.stringify(l)) as Library; }), {
      pull: async ({ seq, id }, n) => structuredClone(this.server.pull(seq, id, n)) as unknown as RemoteItem[],
      push: async (items) => this.server.push(structuredClone(items) as unknown as Parameters<FakeAccount['push']>[0])
    });
    edit(change: (nodes: Library['nodes']) => Library['nodes']) { this.library = { ...this.library, nodes: change(this.library.nodes) }; }
    add(title: string, folder = '') { this.edit((n) => addBookmark(n, { title, url: `https://${title}.vn/`, folder })); }
    id(title: string) { return this.library.nodes.find((n) => n.title === title)!.id; }
    get shown() { return shown(this.library.nodes); }
  }
  it('hai điện thoại thấy cùng một cây; không đổi gì thì không gửi gì', async () => {
    const server = new FakeAccount();
    const [a, b] = [new Phone(server), new Phone(server)];
    for (const [title, folder] of [['mot', ''], ['hai', 'Giáo hội / Kinh'], ['ba', 'Dấu trang khác'], ['bon', '']] as const) a.add(title, folder);
    await a.sync();
    await b.sync();
    expect(b.shown).toEqual(a.shown);
    expect(a.shown).toEqual([': mot', ': bon', 'Giáo hội / Kinh: hai', 'Dấu trang khác: ba']);
    const { seq } = server;
    await a.sync();
    await b.sync();
    expect(server.seq).toBe(seq);
  });
  it('máy này đổi tên, máy kia chuyển thư mục và xóa: giữ cả hai việc', async () => {
    const server = new FakeAccount();
    const [a, b] = [new Phone(server), new Phone(server)];
    a.add('mot');
    a.add('hai');
    await a.sync();
    await b.sync();
    a.edit((n) => updateBookmark(n, a.id('mot'), { title: 'Một mới', url: 'https://mot.vn/', folder: '' }));
    b.edit((n) => updateBookmark(n, b.id('mot'), { title: 'mot', url: 'https://mot.vn/', folder: 'Mới' }));
    b.edit((n) => removeNode(n, b.id('hai')));
    for (const p of [a, b, a]) await p.sync();
    expect(a.shown).toEqual(['Mới: Một mới']);
    expect(b.shown).toEqual(a.shown);
  });
  it('máy đã có dấu trang từ trước thì gộp, mục trùng chỉ còn một', async () => {
    const server = new FakeAccount();
    const a = new Phone(server);
    a.add('mot');
    await a.sync();
    const b = new Phone(server, [{ id: '1', title: 'mot', url: 'https://mot.vn/', folder: '' }, { id: '2', title: 'rieng', url: 'https://rieng.vn/', folder: '' }]);
    await b.sync();
    await a.sync();
    expect(a.shown.sort()).toEqual([': mot', ': rieng']);
    expect(b.shown.sort()).toEqual([': mot', ': rieng']);
  });
  it('tài khoản khác đăng nhập thì không thấy dấu trang của người trước; người trước quay lại thì còn nguyên', () => {
    let library = link(readLibrary(null, [{ id: '1', title: 'của An', url: 'https://a.vn/', folder: '' }]), 'An');
    library = link(library, 'Bình');
    expect(shown(library.nodes)).toEqual([]);
    library = { ...library, nodes: addBookmark(library.nodes, { title: 'của Bình', url: 'https://b.vn/', folder: '' }) };
    library = link(library, 'An');
    expect(shown(library.nodes)).toEqual([': của An']);
    expect(shown(link(library, 'Bình').nodes)).toEqual([': của Bình']);
  });
});
