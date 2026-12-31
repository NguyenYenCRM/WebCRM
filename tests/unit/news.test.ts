import { describe, expect, it, vi } from 'vitest';
import { imageLink, pageImage, parseNewsDate, parseRss } from '../../electron/main/news-parser';

vi.mock('electron', () => ({ app: {}, session: {} }));
const { arrange } = await import('../../electron/main/news');

const NOW = Date.UTC(2026, 11, 31);
const item = (title: string, link = 'https://a.vn/1', date = 'Wed, 30 Dec 2026 12:40:00 +0100') => `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate></item>`;
const titles = (xml: string) => parseRss(xml, 'A', NOW).map((i) => i.title);

describe('đọc RSS', () => {
  it('ba kiểu ghi giờ của các nguồn', () => {
    expect(parseNewsDate('Wed, 30 Dec 2026 12:40:00 +0100')).toBe(Date.UTC(2026, 11, 30, 11, 40));
    expect(parseNewsDate('Wed, 30 Dec 2026 22:03:53 +07:00')).toBe(Date.UTC(2026, 11, 30, 15, 3, 53));
    expect(parseNewsDate('12/30/2026 2:47:00 PM')).toBe(Date.UTC(2026, 11, 30, 7, 47));
    expect(parseNewsDate('12/30/2026 12:05:00 AM')).toBe(Date.UTC(2026, 11, 29, 17, 5));
    expect(parseNewsDate('12/31/2026 9:00:00\u202fAM')).toBe(Date.UTC(2026, 11, 31, 2));
    expect(parseNewsDate('hôm qua')).toBeNull();
  });
  it('CDATA, ký tự mã hóa; thẻ trong mô tả không bị lấy nhầm', () => {
    const xml = `<rss><channel><title>Kênh</title><item><description><![CDATA[<title>sai</title></item>]]></description><title><![CDATA[ Đức &amp; Tin\n &#8220;Mới&#8221; ]]></title><link><![CDATA[https://a.vn/x?a=1&b=2]]></link><pubDate>Wed, 30 Dec 2026 12:40:00 +0100</pubDate></item></channel></rss>`;
    expect(parseRss(xml, 'A', NOW)).toEqual([{ title: 'Đức & Tin “Mới”', url: 'https://a.vn/x?a=1&b=2', source: 'A', publishedAt: Date.UTC(2026, 11, 30, 11, 40), image: null }]);
  });
  it('bỏ thẻ HTML và liên kết không phải http(s)', () => {
    expect(titles(item('&lt;img src=x onerror=alert(1)&gt;Tin') + item('<![CDATA[<script>x</script>Hai]]>'))).toEqual(['Tin', 'x Hai']);
    for (const link of ['javascript:alert(1)', 'file:///etc/passwd', 'webcrm://settings/', 'data:text/html,x', 'https://u:p@a.vn/', '']) expect(titles(item('Tin', link))).toEqual([]);
  });
  it('bỏ bài hẹn giờ, chấp nhận lệch đồng hồ vài phút', () => {
    expect(titles(item('Tin', undefined, 'Wed, 30 Dec 2027 12:40:00 +0100'))).toEqual([]);
    expect(parseRss(item('Tin', undefined, 'Thu, 31 Dec 2026 00:05:00 +0000'), 'A', NOW)[0]!.publishedAt).toBe(NOW);
  });
  it('hình theo cách ghi của từng nguồn', () => {
    const image = (extra: string) => parseRss(item('Tin').replace('</item>', `${extra}</item>`), 'A', NOW)[0]!.image;
    expect(image('<media:content url="https://a.vn/v.mp4" type="video/mp4" /><media:content url="https://a.vn/1.jpeg" width="750" medium="image" type="image/jpeg"/>')).toBe('https://a.vn/1.jpeg');
    expect(image('<enclosure type="image/jpeg" length="1200" url="https://b.vn/1.png?w=1200&amp;h=0&amp;s=x"/>')).toBe('https://b.vn/1.png?w=1200&h=0&s=x');
    expect(image('<description><![CDATA[<a href="https://c.vn"><img src="https://c.vn/1.jpg.avif"/></a>Chữ]]></description>')).toBe('https://c.vn/1.jpg.avif');
    expect(image("<description>&lt;img src='http://c.vn/1.jpg?a=1&amp;amp;b=2'&gt;</description>")).toBe('https://c.vn/1.jpg?a=1&b=2');
    expect(image('<enclosure url="https://a.vn/nhac.mp3" type="audio/mpeg"/>')).toBeNull();
  });
  it('không nhận hình ở thiết bị trong mạng nhà hay giao thức lạ', () => {
    for (const bad of ['https://192.168.1.1/x.jpg', 'https://2130706433/x', 'https://[::1]/x', 'https://localhost/x', 'https://may-in.local/x', 'https://router/x', 'https://a.vn:8443/x', 'data:image/png;base64,AA', 'javascript:1', 'file:///x', '']) expect(imageLink(bad)).toBeNull();
  });
  it('hình đại diện của trang bài viết', () => {
    expect(pageImage('<meta charset="utf-8"><meta property="og:title" content="x"><meta content="https://a.vn/1.jpg?a=1&amp;b=2" property="og:image"/>')).toBe('https://a.vn/1.jpg?a=1&b=2');
    expect(pageImage('<p>Không có</p>')).toBeNull();
  });
  it('dữ liệu hỏng và rất lớn không làm treo', () => {
    const start = Date.now();
    for (const junk of ['<item>', '<item><title>', '<item><enclosure ', '<itemx', '<![CDATA[', '<item></item>']) expect(titles(junk.repeat(300_000))).toEqual([]);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

it('xếp tin mới nhất trước, bỏ bài trùng giữa cột Việt Nam và hai cột riêng', () => {
  const n = (url: string, publishedAt: number) => ({ title: url, url, source: 'A', publishedAt, image: null });
  const result = arrange({ church: [n('c1', 1), n('c2', 2), n('c1', 1)], vietnam: [n('v', 1), n('w', 5), n('h', 4)], world: [n('w', 5)], health: [n('h', 4)] });
  expect(result.church.map((i) => i.url)).toEqual(['c2', 'c1']);
  expect(result.vietnam.map((i) => i.url)).toEqual(['v']);
});
