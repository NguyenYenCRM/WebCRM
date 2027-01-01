import type { Source, Target } from '../../../shared/translate';

/** Chữ trên nút và menu: bộ dịch không có câu xung quanh để hiểu đúng nghĩa. */
const BUTTONS = new Map(Object.entries({
  home: 'Trang chủ', save: 'Lưu', like: 'Thích', following: 'Đang theo dõi', previous: 'Trước', next: 'Tiếp', back: 'Quay lại', close: 'Đóng', about: 'Giới thiệu',
  'about us': 'Về chúng tôi', 'sign up': 'Đăng ký', subscribe: 'Đăng ký theo dõi', copy: 'Sao chép', live: 'Trực tiếp', play: 'Phát', send: 'Gửi', more: 'Thêm',
  code: 'Mã nguồn', 'skip to content': 'Tới phần nội dung', 'skip to main content': 'Tới nội dung chính', share: 'Chia sẻ', top: 'Đầu trang'
}));

export function knownLabel(html: string, source: Source, target: Target): string | null {
  return source === 'en' && target === 'vi' ? BUTTONS.get(html.trim().toLowerCase()) ?? null : null;
}

/** Sửa những lỗi trình bày mà bộ dịch hay mắc: mất dấu cách cạnh hình hoặc đoạn mã, mất chữ hoa đầu câu. */
export function polish(original: string, translated: string): string {
  let text = translated;
  for (const [tag, id] of original.matchAll(/<img id="(\d+)">/g)) {
    const at = original.indexOf(tag);
    const mark = `<img id="${id}">`;
    if (/\s/.test(original[at + tag.length] ?? '')) text = text.replace(new RegExp(`${mark}(?=[\\p{L}\\p{N}(“"])`, 'u'), `${mark} `);
    if (/\s/.test(original[at - 1] ?? '')) text = text.replace(new RegExp(`(?<=[\\p{L}\\p{N},.;:)”"])${mark}`, 'u'), ` ${mark}`);
  }
  const first = /^(?:<[^>]*>|[^\p{L}<])*(\p{L})/u;
  const letter = first.exec(original)?.[1];
  if (letter && letter !== letter.toLowerCase()) text = text.replace(first, (all) => all.slice(0, -1) + all.slice(-1).toUpperCase());
  return text;
}
