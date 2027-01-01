import type { NewsItem } from '../../shared/news';

/** `image` ở đây là địa chỉ trên mạng, null khi RSS không kèm hình. */
export type FeedItem = Omit<NewsItem, 'image'> & { image: string | null };

const MAX_ITEMS = 60;
/** VietNamNet gửi 1.000 bài không theo thứ tự ngày, nên phải đọc hết rồi mới chọn bài mới. */
const MAX_SCAN = 1500;
const MAX_FIELD = 4000;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };

/** Chữ có dấu kiểu HTML (&Ocirc;), Thanh Niên dùng trong tiêu đề. Xếp đúng thứ tự mã ký tự từ 192 tới 255. */
'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
  .split(' ').forEach((name, i) => { NAMED[name] = String.fromCharCode(192 + i); });

const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function decode(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, (whole, dec?: string, hex?: string, name?: string) => {
    if (name) return NAMED[name] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '';
  });
}

/** Đổi CDATA thành chữ đã mã hóa, để thẻ nằm trong nội dung không bị hiểu là thẻ của RSS. */
function flattenCdata(xml: string): string {
  let out = '';
  let at = 0;
  for (;;) {
    const start = xml.indexOf('<![CDATA[', at);
    const end = start < 0 ? -1 : xml.indexOf(']]>', start);
    if (end < 0) return out + xml.slice(at);
    out += xml.slice(at, start) + escapeXml(xml.slice(start + 9, end));
    at = end + 3;
  }
}

/** Nội dung của thẻ `name` đầu tiên từ vị trí `from`. Dò bằng indexOf nên dữ liệu hỏng không làm treo ứng dụng. */
function element(xml: string, name: string, from = 0): { body: string; end: number } | null {
  for (let at = xml.indexOf(`<${name}`, from); at >= 0; at = xml.indexOf(`<${name}`, at + 1)) {
    if (!/[\s>]/.test(xml[at + name.length + 1] ?? '')) continue;
    const open = xml.indexOf('>', at);
    const close = open < 0 ? -1 : xml.indexOf(`</${name}>`, open);
    return close < 0 ? null : { body: xml.slice(open + 1, close), end: close + name.length + 3 };
  }
  return null;
}

/** Chỉ còn chữ thuần: bỏ mọi thẻ HTML, ký tự điều khiển và ký tự đảo chiều chữ. */
function plainText(raw: string): string {
  const html = decode(raw.slice(0, MAX_FIELD)).replace(/<[a-z/!][^<>]*>/gi, ' ');
  return decode(decode(html)).replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
}

function webLink(raw: string): string | null {
  const text = decode(raw.slice(0, MAX_FIELD)).trim();
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  return /^https?:$/.test(url.protocol) && !url.username && !url.password && url.href.length <= 2000 ? url.href : null;
}

/** Các thẻ mở `<name …>` trong đoạn chữ, tối đa 20 thẻ. */
function tags(xml: string, name: string): string[] {
  const found: string[] = [];
  for (let at = xml.indexOf(`<${name}`); at >= 0 && found.length < 20; at = xml.indexOf(`<${name}`, at + 1)) {
    const end = xml.indexOf('>', at);
    if (end < 0) break;
    if (/\s/.test(xml[at + name.length + 1] ?? '')) found.push(xml.slice(at, Math.min(end, at + MAX_FIELD)));
  }
  return found;
}

function attribute(tag: string, name: string): string {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return match?.[1] ?? match?.[2] ?? '';
}

/** Chỉ nhận https và tên miền công khai, để tin tức không khiến ứng dụng gọi vào thiết bị trong mạng nhà. */
export function imageLink(raw: string): string | null {
  const link = webLink(raw);
  if (!link) return null;
  const url = new URL(link);
  if (url.port || !/^(?=.*\.)[a-z\d.-]+\.[a-z][a-z\d-]*$/i.test(url.hostname) || /\.(?:local|localhost|internal|lan|home|arpa)$/i.test(url.hostname)) return null;
  url.protocol = 'https:';
  return url.href;
}

/** Mỗi nguồn ghi hình một kiểu: media:content (Vatican News), enclosure (Tuổi Trẻ, VnExpress), thẻ img trong mô tả (VietnamPlus) hay trong toàn văn (TGP Huế). Bỏ biểu tượng cảm xúc của WordPress và ảnh đếm lượt xem của NPR. */
function findImage(item: string): string | null {
  const html = (name: string): string => decode((element(item, name)?.body ?? '').slice(0, 5 * MAX_FIELD));
  const candidates = [
    ...tags(item, 'media:content').filter((t) => /image/i.test(attribute(t, 'medium') + attribute(t, 'type'))).map((t) => attribute(t, 'url')),
    ...tags(item, 'media:thumbnail').map((t) => attribute(t, 'url')),
    ...tags(item, 'enclosure').filter((t) => /^image\//i.test(attribute(t, 'type'))).map((t) => attribute(t, 'url')),
    ...[html('description'), html('content:encoded')].flatMap((h) => tags(h, 'img')).map((t) => attribute(t, 'src')).filter((src) => !/\.svg(?:$|\?)|\/emoji\/|\/tracking\//i.test(src))
  ];
  for (const candidate of candidates) {
    if (candidate.includes('vf-missing-image')) continue; // hình "chưa có ảnh" của RFI
    const link = imageLink(candidate);
    if (link) return link;
  }
  return null;
}

/** Video YouTube nhúng trong bài, như các bài thánh lễ của TGP Huế. */
function findVideo(item: string): string | null {
  const html = decode(element(item, 'content:encoded')?.body ?? '');
  for (const tag of tags(html, 'iframe')) {
    const id = /^(?:https?:)?\/\/www\.youtube(?:-nocookie)?\.com\/embed\/(?!videoseries|live_stream)([\w-]{11})(?:$|[?&#])/.exec(decode(attribute(tag, 'src')))?.[1];
    if (id) return id;
  }
  return null;
}

const videoImage = (id: string): string => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** Danh sách video mới của một kênh YouTube (Atom). Bỏ Shorts vì là video dọc, không vừa khung. */
function parseChannel(xml: string, source: string, now: number): FeedItem[] {
  const items: FeedItem[] = [];
  let at = 0;
  for (let count = 0; count < MAX_ITEMS; count++) {
    const entry = element(xml, 'entry', at);
    if (!entry) break;
    at = entry.end;
    const field = (name: string): string => element(entry.body, name)?.body ?? '';
    const id = field('yt:videoId').trim();
    const title = plainText(field('title'));
    const date = parseNewsDate(field('published'));
    const short = tags(entry.body, 'link').some((t) => attribute(t, 'href').includes('/shorts/'));
    if (!/^[\w-]{11}$/.test(id) || !title || short || date === null || date > now + 10 * 60_000) continue;
    items.push({ title, url: `https://www.youtube.com/watch?v=${id}`, source, publishedAt: Math.min(date, now), image: videoImage(id), video: id });
  }
  return items.sort((a, b) => b.publishedAt - a.publishedAt);
}

/** Hình đại diện mà trang bài viết khai báo, dùng khi RSS không kèm hình. */
export function pageImage(html: string): string | null {
  for (let at = html.indexOf('<meta'), count = 0; at >= 0 && count < 200; at = html.indexOf('<meta', at + 5), count++) {
    const tag = html.slice(at, at + MAX_FIELD).split('>', 1)[0]!;
    if (attribute(tag, 'property').toLowerCase() === 'og:image') return imageLink(attribute(tag, 'content'));
  }
  return null;
}

/** Tuổi Trẻ ghi "12/30/2026 2:47:00 PM" theo giờ Việt Nam, có khi dùng dấu cách đặc biệt trước AM/PM; VietnamPlus ghi "+07:00"; các nguồn khác theo chuẩn RSS. */
export function parseNewsDate(raw: string): number | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2}) ([AP])M$/i.exec(text);
  let time: number;
  if (local) {
    const [month, day, year, hour, minute, second] = local.slice(1, 7).map(Number) as [number, number, number, number, number, number];
    time = Date.UTC(year, month - 1, day, (hour % 12) + (local[7]!.toUpperCase() === 'P' ? 12 : 0) - 7, minute, second);
  } else {
    time = Date.parse(text.replace(/([+-]\d{2}):(\d{2})$/, '$1$2'));
  }
  return Number.isFinite(time) ? time : null;
}

export function parseRss(text: string, source: string, now: number): FeedItem[] {
  const xml = flattenCdata(text);
  if (xml.includes('xmlns:yt=')) return parseChannel(xml, source, now);
  const items: FeedItem[] = [];
  let at = 0;
  for (let count = 0; count < MAX_SCAN; count++) {
    const item = element(xml, 'item', at);
    if (!item) break;
    at = item.end;
    const field = (name: string): string => element(item.body, name)?.body ?? '';
    const title = plainText(field('title'));
    const url = webLink(field('link'));
    const date = parseNewsDate(decode(field('pubDate')));
    // RFI xen vào các mục của đài như "NGHE ĐÀI", "TIN TỔNG HỢP": tên viết hoa hết và không có mô tả.
    if (title === title.toUpperCase() && /\p{L}/u.test(title) && !plainText(field('description'))) continue;
    // Bài hẹn giờ đăng chưa tới lúc thì bỏ, để không chiếm mãi đầu cột; lệch đồng hồ vài phút thì chấp nhận.
    if (title && url && date !== null && date <= now + 10 * 60_000) {
      const video = findVideo(item.body);
      items.push({ title, url, source, publishedAt: Math.min(date, now), image: findImage(item.body) ?? (video && videoImage(video)), video });
    }
  }
  return items.sort((a, b) => b.publishedAt - a.publishedAt).slice(0, MAX_ITEMS);
}
