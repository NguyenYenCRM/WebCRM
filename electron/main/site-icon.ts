import { nativeImage, type Session } from 'electron';
import { MAX_FAVICON } from '../database/validate';
import { smallerIco } from './icon-parser';
import { isWebUrl } from './navigation-manager';
import { readLimited } from './read-limited';

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 10_000;
const SIZES = [64, 32];

const dataUrl = (type: string, bytes: Buffer): string => `data:${type};base64,${bytes.toString('base64')}`;

/** Đưa biểu tượng về dạng data: đủ nhỏ để lưu cùng dấu trang và gửi khi đồng bộ. Null khi không thu nhỏ được. */
export function compactIcon(type: string, bytes: Buffer): string | null {
  const whole = dataUrl(type, bytes);
  const known = /^image\/[a-z0-9.+-]+$/.test(type);
  if (known && whole.length <= MAX_FAVICON) return whole;
  // Base64 dài hơn bản gốc một phần ba; chừa chỗ cho phần đầu của địa chỉ data:.
  const ico = smallerIco(bytes, Math.floor(MAX_FAVICON * 0.75) - 64);
  if (ico) return dataUrl(ico.type, ico.bytes);
  // Máy chủ khai sai kiểu cũng tới đây: chỉ nhận nếu giải mã được thành ảnh.
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) return null;
  const { width, height } = image.getSize();
  for (const size of SIZES) {
    const small = Math.max(width, height) <= size ? image : image.resize(width > height ? { width: size, quality: 'best' } : { height: size, quality: 'best' });
    const url = small.toDataURL();
    if (url.length <= MAX_FAVICON) return url;
  }
  return null;
}

/** Tải một biểu tượng. Không ném lỗi: không có thì trả về null. */
export async function fetchIcon(session: Session, url: string, init: RequestInit = {}): Promise<string | null> {
  try {
    if (/^data:image\//i.test(url)) {
      if (url.length <= MAX_FAVICON) return url;
      const [, type = '', base64 = ''] = /^data:([^;,]+)[^,]*;base64,(.*)$/is.exec(url) ?? [];
      return base64 ? compactIcon(type.toLowerCase(), Buffer.from(base64, 'base64')) : null;
    }
    if (!isWebUrl(url)) return null;
    const response = await session.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return null;
    const bytes = await readLimited(response, MAX_BYTES);
    return bytes.length ? compactIcon((response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase(), bytes) : null;
  } catch {
    return null;
  }
}
