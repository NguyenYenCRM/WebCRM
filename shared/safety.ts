/** Chặn trang nguy hiểm, người lớn và cờ bạc: phần dùng chung giữa main, giao diện máy tính và giao diện điện thoại. */

export const SAFETY_CATEGORIES = ['danger', 'adult', 'gambling'] as const;
export type SafetyCategory = (typeof SAFETY_CATEGORIES)[number];

export interface SafetySwitches {
  danger: boolean;
  adult: boolean;
  gambling: boolean;
  /** Các trang luôn được mở. */
  allowed: readonly string[];
}

export const MAX_ALLOWED = 200;

/** Lời hiện ở trang chặn. */
export const BLOCK_TEXT: Record<SafetyCategory, { title: string; text: string }> = {
  danger: {
    title: 'Trang này có thể nguy hiểm',
    text: 'Trang này nằm trong danh sách lừa đảo hoặc chứa mã độc. Nó có thể lấy mật khẩu, thông tin ngân hàng hoặc cài phần mềm xấu vào máy của bạn. Đừng nhập thông tin hay tải gì từ đây.'
  },
  adult: { title: 'Trang này đã bị chặn', text: 'WebCRM chặn các trang có nội dung khiêu dâm.' },
  gambling: { title: 'Trang này đã bị chặn', text: 'WebCRM chặn các trang cờ bạc, cá cược.' }
};

/** Tên miền của một địa chỉ web, bỏ "www."; rỗng khi không phải trang web. */
export function siteOf(url: string): string {
  const address = url.replace(/^view-source:/i, '');
  if (!/^https?:\/\//i.test(address) || !URL.canParse(address)) return '';
  return new URL(address).hostname.replace(/\.$/, '').replace(/^www\./, '');
}

/** Người dùng gõ tên trang hay dán cả địa chỉ đều được; null khi không hiểu được. */
export function readSite(text: string): string | null {
  const typed = text.trim();
  const site = siteOf(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
  return /^[^\s.]+(\.[^\s.]+)+$/.test(site) ? site : null;
}

/** Danh sách trang luôn được mở, mỗi dòng một tên. */
export function parseSites(text: string): string[] {
  return [...new Set(text.split('\n').map(readSite).filter((s): s is string => s !== null))].sort().slice(0, MAX_ALLOWED);
}

/** "a.b.c" thuộc về "b.c". */
export const belongsTo = (site: string, owner: string): boolean => site === owner || site.endsWith(`.${owner}`);
