import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addVisit, importBookmarks, MAX_HISTORY, readHistory, readSaved, renameVisit, search, topSites } from '../../mobile/ui/src/model';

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
    expect(once.map((b) => [b.folder, b.url])).toEqual([['A / B', 'https://a.vn/']]);
    expect(importBookmarks(html, once)).toEqual(once);
  });
});
