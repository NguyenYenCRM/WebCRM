import { describe, expect, it } from 'vitest';
import { imageLink, pageImage, parseNewsDate, parseRss } from '../../electron/main/news-parser';
import { arrange, COLUMNS, dueSources, newer, TICK_MS, waitFor } from '../../electron/main/news-sources';

const NOW = Date.UTC(2026, 11, 31);
const item = (title: string, link = 'https://a.vn/1', date = 'Wed, 30 Dec 2026 12:40:00 +0100') => `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate></item>`;
const titles = (xml: string) => parseRss(xml, 'A', NOW).map((i) => i.title);

describe('lịch hỏi tin', () => {
  const MIN = 60_000;
  const all = COLUMNS.flatMap(({ sources }) => sources.map(([, url]) => url));
  const hosts = (urls: string[]) => urls.map((u) => new URL(u).host);
  it('mỗi địa chỉ chỉ nằm ở một cột và dùng https', () => {
    expect(new Set(all).size).toBe(all.length);
    expect(all.every((u) => u.startsWith('https://'))).toBe(true);
  });
  it('nguồn đăng dày hỏi lại sau 2 phút, đăng thưa 15 phút, lỗi thì giãn dần', () => {
    expect(waitFor(NOW - MIN, 0, NOW)).toBe(TICK_MS);
    expect(waitFor(NOW - 50 * MIN, 0, NOW)).toBe(5 * MIN);
    expect(waitFor(0, 0, NOW)).toBe(15 * MIN);
    expect([1, 2, 3, 9].map((n) => waitFor(NOW, n, NOW) / MIN)).toEqual([4, 8, 16, 30]);
  });
  it('lần đầu hỏi hết; sau đó mỗi trang tối đa hai địa chỉ, và địa chỉ nào cũng tới lượt', () => {
    const plans = new Map<string, { due: number; failures: number }>();
    expect(dueSources(plans, NOW)).toHaveLength(all.length);
    for (const url of all) plans.set(url, { due: NOW + TICK_MS, failures: 0 });
    expect(dueSources(plans, NOW)).toEqual([]);
    const seen = new Set<string>();
    for (let tick = 1; tick <= 7; tick++) {
      const now = NOW + tick * TICK_MS;
      const due = dueSources(plans, now).map(([, url]) => url);
      for (const host of new Set(hosts(due))) expect(hosts(due).filter((h) => h === host).length).toBeLessThanOrEqual(2);
      for (const url of due) { seen.add(url); plans.set(url, { due: now + TICK_MS, failures: 0 }); }
    }
    expect(seen.size).toBe(all.length);
  });
});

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
    expect(parseRss(xml, 'A', NOW)).toEqual([{ title: 'Đức & Tin “Mới”', url: 'https://a.vn/x?a=1&b=2', source: 'A', publishedAt: Date.UTC(2026, 11, 30, 11, 40), image: null, video: null }]);
  });
  it('chữ có dấu và năm hai chữ số kiểu Thanh Niên', () => {
    expect(titles(item('<![CDATA[&Ocirc;m ch&oacute; c&#432;ng m&#7895;i ng&agrave;y]]>') + item('<![CDATA[Gọi &amp;apos;cứu&amp;apos;]]>'))).toEqual(['Ôm chó cưng mỗi ngày', "Gọi 'cứu'"]);
    expect(parseNewsDate('Fri, 01 Jan 27 17:03:37 +0700')).toBe(Date.UTC(2027, 0, 1, 10, 3, 37));
  });
  it('nguồn gửi nhiều bài không theo thứ tự: lấy các bài mới nhất', () => {
    const xml = Array.from({ length: 100 }, (_, i) => item(`Tin ${i}`, `https://a.vn/${i}`, new Date(NOW - (100 - i) * 60_000).toUTCString())).join('');
    expect(titles(xml)).toHaveLength(60);
    expect(titles(xml).slice(0, 2)).toEqual(['Tin 99', 'Tin 98']);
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
    expect(image('<content:encoded><![CDATA[<p><img src="https://s.w.org/images/core/emoji/15/svg/1f3e1.svg"><img class="x" src="http://d.vn/2.jpg"></p>]]></content:encoded>')).toBe('https://d.vn/2.jpg');
    expect(image('<enclosure url="https://a.vn/nhac.mp3" type="audio/mpeg"/>')).toBeNull();
  });
  it('RFI: bỏ mục của đài và hình thế chỗ', () => {
    const item = (title: string, description: string, image: string) => `<item><category>Quốc tế</category><title>${title}</title><link>https://www.rfi.fr/vi/${image}</link><description>${description}</description><media:thumbnail url="https://s.rfi.fr/w:1024/${image}"/><enclosure url="https://s.rfi.fr/w:1024/${image}" type="image/jpeg" length="0"/><guid isPermaLink="false">a</guid><pubDate>${new Date(NOW).toUTCString()}</pubDate></item>`;
    const items = parseRss(item('NGHE ĐÀI', '', 'dai.jpg') + item('TIN TỔNG HỢP', '', 'a.png') + item('Thế giới bước sang năm 2027', '\nĐể lại một năm 2026.\n', 'nam-moi.jpg') + item('Bài chưa có ảnh', 'Mô tả', 'vf-missing-image-1.png') + item('COP31', 'Hội nghị khí hậu', 'cop.jpg'), 'RFI Tiếng Việt', NOW);
    expect(items.map((i) => [i.title, i.image])).toEqual([['Thế giới bước sang năm 2027', 'https://s.rfi.fr/w:1024/nam-moi.jpg'], ['Bài chưa có ảnh', null], ['COP31', 'https://s.rfi.fr/w:1024/cop.jpg']]);
  });
  it('kênh YouTube: lấy video, bỏ Shorts và mã lạ', () => {
    const entry = (id: string, kind = 'watch?v=') => `<entry><id>yt:video:${id}</id><yt:videoId>${id}</yt:videoId><title>Video &quot;${id}&quot;</title><link rel="alternate" href="https://www.youtube.com/${kind}${id}"/><published>2026-12-30T05:00:00+00:00</published></entry>`;
    const xml = `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"><title>Kênh</title><published>2015-01-01T00:00:00+00:00</published>${entry('abcdefghij1')}${entry('abcdefghij2', 'shorts/')}${entry('../../evil?')}</feed>`;
    expect(parseRss(xml, 'AP', NOW)).toEqual([{ title: 'Video "abcdefghij1"', url: 'https://www.youtube.com/watch?v=abcdefghij1', source: 'AP', publishedAt: Date.UTC(2026, 11, 30, 5), image: 'https://i.ytimg.com/vi/abcdefghij1/hqdefault.jpg', video: 'abcdefghij1' }]);
  });
  it('video nhúng trong bài: lấy mã và hình của video', () => {
    const item = (src: string) => parseRss(`<item><title>a</title><link>https://a.vn/1</link><pubDate>${new Date(NOW).toUTCString()}</pubDate><content:encoded><![CDATA[<p>x</p><iframe width="1" src="${src}"></iframe>]]></content:encoded></item>`, 'x', NOW)[0]!;
    expect(item('https://www.youtube.com/embed/abcdefghij1?feature=oembed&#038;rel=0')).toMatchObject({ video: 'abcdefghij1', image: 'https://i.ytimg.com/vi/abcdefghij1/hqdefault.jpg' });
    expect(item('https://www.youtube.com.evil.vn/embed/abcdefghij1').video).toBeNull();
    expect(item('https://www.youtube.com/embed/videoseries?list=abc').video).toBeNull();
  });
  it('bỏ ảnh đếm lượt xem của NPR', () => {
    const body = "<content:encoded><![CDATA[<img src='undefined'/><img src='https://media.npr.org/include/images/tracking/npr-rss-pixel.png?story=1'/>]]></content:encoded>";
    expect(parseRss(`<item><title>a</title><link>https://a.vn/1</link><pubDate>${new Date(NOW).toUTCString()}</pubDate>${body}</item>`, 'NPR', NOW)[0]!.image).toBeNull();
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

describe('xếp tin vào cột', () => {
  const HOUR = 3_600_000;
  const n = (url: string, hoursAgo: number, source = 'A', title = url) => ({ title, url, source, publishedAt: NOW - hoursAgo * HOUR, image: null, video: null });
  const empty = { church: [], vietnam: [], world: [], health: [] };
  const urls = (items: { url: string }[]) => items.map((i) => i.url);

  it('tin mới nhất trước, bỏ bài trùng giữa cột Việt Nam và hai cột riêng', () => {
    const result = arrange({ church: [n('c1', 2), n('c2', 1), n('c1', 2)], vietnam: [n('v', 5), n('w', 1), n('h', 2)], world: [n('w', 1)], health: [n('h', 2)] }, NOW);
    expect(urls(result.church)).toEqual(['c2', 'c1']);
    expect(urls(result.vietnam)).toEqual(['v']);
  });
  it('nguồn đăng dày không chiếm hết cột', () => {
    const many = Array.from({ length: 30 }, (_, i) => n(`a${i}`, i / 10));
    const result = arrange({ ...empty, vietnam: [...many, n('b0', 4, 'B'), n('b1', 6, 'B'), n('c0', 5, 'C')] }, NOW).vietnam;
    expect(urls(result).slice(0, 6)).toEqual(['a0', 'b0', 'c0', 'a1', 'b1', 'a2']);
    expect(result).toHaveLength(20);
  });
  it('hãng tin quốc tế xen kẽ với báo trong nước', () => {
    const world = [n('a', 1, 'A'), n('b', 2, 'B'), n('c', 3, 'C'), n('dw', 20, 'DW'), n('ap', 9, 'AP')];
    expect(urls(arrange({ ...empty, world }, NOW).world)).toEqual(['a', 'ap', 'b', 'dw', 'c']);
  });
  it('cứ bốn chỗ có một video, bắt đầu từ đầu cột; video quá cũ thì bỏ', () => {
    const clip = (id: string, hoursAgo: number, source: string) => ({ ...n(`https://www.youtube.com/watch?v=${id}`, hoursAgo, source, id), video: id });
    const world = [n('a', 1), n('b', 2), n('c', 3), n('d', 4), clip('v1', 5, 'AP'), clip('v2', 6, 'AP'), clip('v3', 20, 'DW'), clip('cu', 60, 'DW')];
    expect(arrange({ ...empty, world }, NOW).world.map((i) => i.title)).toEqual(['v1', 'a', 'b', 'c', 'v3', 'd', 'v2']);
  });
  it('một video vừa ở kênh vừa nhúng trong bài thì chỉ hiện một lần', () => {
    const church = [{ ...n('bai', 1), video: 'abc' }, { ...n('https://www.youtube.com/watch?v=abc', 2), video: 'abc' }, n('khac', 3)];
    expect(urls(arrange({ ...empty, church }, NOW).church)).toEqual(['https://www.youtube.com/watch?v=abc', 'khac']);
  });
  it('nguồn trả về bản cũ thì giữ tin đã có', () => {
    expect(urls(newer([n('moi', 1)], [n('cu', 900)]))).toEqual(['moi']);
    expect(urls(newer([n('moi', 2)], [n('moi hon', 1)]))).toEqual(['moi hon']);
    expect(urls(newer(undefined, [n('dau', 900)]))).toEqual(['dau']);
  });
  it('tin quá cũ không được chia chỗ lên trên', () => {
    expect(urls(arrange({ ...empty, world: [n('cu', 50, 'B'), n('a0', 1), n('a1', 2)] }, NOW).world)).toEqual(['a0', 'a1', 'cu']);
  });
  it('bài đăng lại thì giữ nguồn đăng trước', () => {
    expect(urls(arrange({ ...empty, church: [n('lai', 1, 'B', 'Cùng tựa'), n('goc', 3, 'A', 'Cùng Tựa')] }, NOW).church)).toEqual(['goc']);
  });
});
