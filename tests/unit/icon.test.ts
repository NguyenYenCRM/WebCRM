import { describe, expect, it } from 'vitest';
import { WebCrmData } from '../../electron/database';
import { iconLinks, smallerIco } from '../../electron/main/icon-parser';

/** File .ico với từng cỡ [cạnh, số byte, có phải PNG]. */
function ico(images: [number, number, boolean][]): Buffer {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  const parts = images.map(([, length, png]) => Buffer.concat([Buffer.from(png ? '89504e47' : '28000000', 'hex'), Buffer.alloc(length - 4, 7)]));
  let at = head.length;
  images.forEach(([size, length], i) => {
    head[6 + i * 16] = size % 256;
    head.writeUInt16LE(32, 6 + i * 16 + 6);
    head.writeUInt32LE(length, 6 + i * 16 + 8);
    head.writeUInt32LE(at, 6 + i * 16 + 12);
    at += length;
  });
  return Buffer.concat([head, ...parts]);
}

describe('biểu tượng website', () => {
  it('file .ico lớn: lấy một cỡ vừa đủ nét', () => {
    const big = ico([[16, 1000, false], [32, 4000, false], [48, 9000, false], [256, 90_000, true]]);
    const small = smallerIco(big, 24_000)!;
    expect([small.type, small.bytes.length, small.bytes[6]]).toEqual(['image/x-icon', 22 + 4000, 32]);
    expect(small.bytes.readUInt32LE(18)).toBe(22);
    expect(smallerIco(ico([[16, 1000, false], [48, 5000, true]]), 24_000)).toMatchObject({ type: 'image/png' });
  });
  it('không phải .ico, bị cắt cụt hoặc không cỡ nào vừa thì bỏ', () => {
    expect(smallerIco(Buffer.from('<html>'), 24_000)).toBeNull();
    expect(smallerIco(Buffer.alloc(0), 24_000)).toBeNull();
    expect(smallerIco(ico([[32, 4000, false]]).subarray(0, 300), 24_000)).toBeNull();
    expect(smallerIco(ico([[0, 90_000, true]]), 24_000)).toBeNull();
  });
  it('đọc biểu tượng trang khai báo, bỏ địa chỉ lạ', () => {
    const html = `<link rel="apple-touch-icon" href="/to.png"><link rel="stylesheet" href="/a.css"><LINK REL='Shortcut Icon' HREF='img/a.ico?x=1&amp;y=2'>
      <link rel=icon href="javascript:alert(1)"><link rel="icon" href="//cdn.vn/b.svg">`;
    expect(iconLinks(html, 'https://a.vn/vi/')).toEqual(['https://a.vn/vi/img/a.ico?x=1&y=2', 'https://cdn.vn/b.svg', 'https://a.vn/to.png']);
    expect(iconLinks(`<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><circle r='9'/></svg>">`, 'https://a.vn/')[0]).toMatch(/^data:image\/svg\+xml,.*circle/);
    expect(iconLinks('<link rel=icon href=/gon.png>', 'https://a.vn/')).toEqual(['https://a.vn/gon.png']);
    expect(iconLinks('<link '.repeat(20_000) + '"', 'https://a.vn/')).toEqual([]);
  });
  it('ghi biểu tượng không đổi giờ sửa của dấu trang', () => {
    let now = 1000;
    const data = WebCrmData.open(':memory:', { now: () => now });
    const { bookmarks, sync } = data.forProfile('default');
    const { id } = bookmarks.add({ url: 'https://a.vn/', title: 'A' });
    now = 5000;
    expect(bookmarks.setIcon(id, 'data:image/png;base64,AAAA').faviconUrl).toBe('data:image/png;base64,AAAA');
    sync.link('x');
    expect(sync.merge([], 0).push[0]).toMatchObject({ icon: 'data:image/png;base64,AAAA', editedAt: 1000 });
    expect(bookmarks.count()).toBe(1);
    data.close();
  });

  it('ghi nhiều biểu tượng một lần: đủ cả, một mục lỗi thì không ghi gì', () => {
    const { bookmarks } = WebCrmData.open(':memory:').forProfile('default');
    const [a, b] = ['https://a.vn/', 'https://b.vn/'].map((url) => bookmarks.add({ url, title: url }).id) as [number, number];
    const icon = 'data:image/png;base64,AAAA';
    expect(() => bookmarks.setIcons([[a, icon], [999_999, icon]])).toThrow();
    expect(bookmarks.get(a).faviconUrl).toBeNull();
    bookmarks.setIcons([[a, icon], [b, icon]]);
    expect([a, b].map((id) => bookmarks.get(id).faviconUrl)).toEqual([icon, icon]);
  });
});
