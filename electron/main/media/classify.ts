/** Nhận ra video và âm thanh từ những gì trang đã nạp. Không import Electron để kiểm thử được riêng. */

export type MediaSignal =
  /** Một file trọn vẹn, tải thẳng được. */
  | 'file'
  /** Danh sách phát HLS hoặc DASH. */
  | 'manifest';

export const MEDIA_EXTENSION = /\.(mp4|m4v|webm|mov|mkv|ogv|mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i;

export interface ResourceInfo {
  url: string;
  /** initiatorType của trình duyệt: "video", "xmlhttprequest"… */
  initiator: string;
  /** Rỗng khi máy chủ khác tên miền không cho trang biết. */
  contentType: string;
}

export function classify({ url, initiator, contentType }: ResourceInfo): MediaSignal | null {
  if (!URL.canParse(url) || !/^https?:/i.test(url)) return null;
  const type = contentType.split(';')[0]!.trim().toLowerCase();
  const { pathname } = new URL(url);
  if (type.includes('mpegurl') || type === 'application/dash+xml' || /\.(m3u8|mpd)$/i.test(pathname)) return 'manifest';
  // Mẩu video do mã trang tự ghép không phải file trọn vẹn, nên chỉ nhận những gì chính thẻ video hoặc audio nạp.
  return /^(video|audio)$/.test(initiator) && (MEDIA_EXTENSION.test(pathname) || /^(video|audio)\//.test(type)) ? 'file' : null;
}

/**
 * Các trang xem video quen thuộc tải sẵn đoạn xem trước ở trang chủ, nên nhìn địa chỉ mới biết chắc.
 * true/false là chắc chắn, null là để phần dò trong trang quyết định.
 */
export function videoPage(url: string): boolean | null {
  if (!URL.canParse(url)) return null;
  const { hostname, pathname, searchParams } = new URL(url);
  switch (hostname.replace(/^(www|m|music)\./, '')) {
    case 'youtube.com': return (pathname === '/watch' && searchParams.has('v')) || /^\/(shorts|live|embed)\/[\w-]+/.test(pathname);
    case 'vimeo.com': return /\/\d{5,}/.test(pathname) || null;
    case 'dailymotion.com': return /^\/video\/\w+/.test(pathname) || null;
    case 'tiktok.com': return /\/video\/\d+/.test(pathname) || null;
    case 'facebook.com': return /\/(videos|reel)\//.test(pathname) || (/^\/watch\/?$/.test(pathname) && searchParams.has('v')) || null;
    default: return null;
  }
}
