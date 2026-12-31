import { decode } from './news-parser';

const MAX_LINKS = 200;
const HEADER = 6;
const ENTRY = 16;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
/** Đủ nét cho màn hình có mật độ điểm ảnh gấp đôi. */
const WANTED = 32;

/**
 * File .ico gồm nhiều cỡ, có khi hơn trăm KB. Lấy ra một cỡ vừa đủ nét, nhỏ hơn `maxBytes`.
 * Null khi không phải file .ico hoặc không cỡ nào vừa.
 */
export function smallerIco(file: Buffer, maxBytes: number): { type: string; bytes: Buffer } | null {
  if (file.length < HEADER || file.readUInt32LE(0) !== 0x00010000) return null;
  const images: { size: number; depth: number; entry: Buffer; data: Buffer }[] = [];
  for (let i = 0; i < Math.min(file.readUInt16LE(4), 64); i++) {
    const at = HEADER + i * ENTRY;
    if (at + ENTRY > file.length) break;
    const entry = Buffer.from(file.subarray(at, at + ENTRY));
    const start = entry.readUInt32LE(12);
    const end = start + entry.readUInt32LE(8);
    if (end <= start || end > file.length || end - start + HEADER + ENTRY > maxBytes) continue;
    // Số 0 nghĩa là 256 điểm ảnh.
    images.push({ size: entry[0] || 256, depth: entry.readUInt16LE(6), entry, data: file.subarray(start, end) });
  }
  const distance = (size: number): number => (size >= WANTED ? size - WANTED : 1000 - size);
  const best = images.sort((a, b) => distance(a.size) - distance(b.size) || b.depth - a.depth)[0];
  if (!best) return null;
  if (best.data.subarray(0, 4).equals(PNG)) return { type: 'image/png', bytes: best.data };
  best.entry.writeUInt32LE(HEADER + ENTRY, 12);
  return { type: 'image/x-icon', bytes: Buffer.concat([Buffer.from([0, 0, 1, 0, 1, 0]), best.entry, best.data]) };
}

/** Trang chủ được nén gọn hay bỏ dấu ngoặc kép: rel=icon href=/a.png. */
function attribute(tag: string, name: string): string {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? '';
}

/** Địa chỉ các biểu tượng mà trang khai báo, loại nhỏ gọn trước. */
export function iconLinks(html: string, base: string): string[] {
  const found: { url: string; order: number }[] = [];
  let links = 0;
  // Dấu ">" trong ngoặc kép không kết thúc thẻ: biểu tượng SVG hay được viết thẳng vào href.
  for (const [tag] of html.matchAll(/<link\b(?:[^>"']|"[^"]{0,40000}"|'[^']{0,40000}'){0,200}>/gi)) {
    if (++links > MAX_LINKS) break;
    const rel = attribute(tag, 'rel').toLowerCase().split(/\s+/);
    const touch = rel.includes('apple-touch-icon');
    if (!rel.includes('icon') && !touch) continue;
    const href = decode(attribute(tag, 'href')).trim();
    if (!href || !URL.canParse(href, base)) continue;
    const { href: url } = new URL(href, base);
    if (/^(?:https?:|data:image\/)/i.test(url)) found.push({ url, order: touch ? 1 : 0 });
  }
  return [...new Set(found.sort((a, b) => a.order - b.order).map((f) => f.url))];
}
