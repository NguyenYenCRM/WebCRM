import { DataError } from './errors';

/**
 * Dữ liệu tới đây thường đi qua IPC, nên kiểu TypeScript không bảo đảm gì lúc chạy.
 * Mọi repository kiểm tra đầu vào bằng các hàm này.
 */

const invalid = (message: string) => new DataError('VALIDATION', message);

export function text(value: unknown, field: string, max = 2000): string {
  if (typeof value !== 'string') throw invalid(`${field} phải là chuỗi.`);
  const trimmed = value.trim();
  if (!trimmed) throw invalid(`${field} không được để trống.`);
  return truncate(trimmed, max);
}

/** Tiêu đề đến từ trang web: không bắt buộc, chỉ cắt bớt khi quá dài. */
export function looseText(value: unknown, max = 2000): string {
  return typeof value === 'string' ? truncate(value.trim(), max) : '';
}

/** Cắt theo ký tự đầy đủ, không để lại nửa ký tự emoji. */
function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
}

export function integer(value: unknown, field: string, min = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    throw invalid(`${field} phải là số nguyên từ ${min} trở lên.`);
  }
  return value;
}

export function limit(value: unknown, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  return Math.min(integer(value, 'limit', 1), max);
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (!allowed.includes(value as T)) {
    throw invalid(`${field} phải là một trong: ${allowed.join(', ')}.`);
  }
  return value as T;
}

const MAX_URL = 32_768;

/** Chuẩn hóa URL và bỏ user:password@, vì không được lưu mật khẩu dạng văn bản thuần. */
export function url(
  value: unknown,
  field = 'Địa chỉ',
  protocols: readonly string[] = ['http:', 'https:', 'file:', 'ftp:'],
): string {
  if (typeof value !== 'string') throw invalid(`${field} phải là chuỗi.`);
  if (value.length > MAX_URL) throw invalid(`${field} quá dài.`);
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch (error) {
    throw new DataError('VALIDATION', `${field} không hợp lệ.`, error);
  }
  if (!protocols.includes(parsed.protocol)) {
    throw invalid(`${field} dùng giao thức không được hỗ trợ (${parsed.protocol}).`);
  }
  if (parsed.username || parsed.password) {
    parsed.username = '';
    parsed.password = '';
  }
  return parsed.href;
}

export const WEB_PROTOCOLS = ['http:', 'https:'] as const;

/** Biểu tượng dạng data: dài hơn mức này không được lưu; máy chủ đồng bộ cũng từ chối. */
export const MAX_FAVICON = 32_768;

/** Favicon: nhận http(s) hoặc ảnh data: nhỏ. Giá trị lạ thì bỏ qua, không báo lỗi. */
export function favicon(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  if (/^data:image\//i.test(value)) return value.length <= MAX_FAVICON ? value : null;
  try {
    return url(value, 'Favicon', WEB_PROTOCOLS);
  } catch {
    return null;
  }
}

export function origin(value: unknown): string {
  return new URL(url(value, 'Website', WEB_PROTOCOLS)).origin;
}

/** Nhận "example.com", "www.example.com" hoặc cả một URL, trả về tên miền không có www. */
export function host(value: unknown): string {
  const raw = text(value, 'Tên miền');
  const parsed = new URL(url(raw.includes('://') ? raw : `http://${raw}`, 'Tên miền', WEB_PROTOCOLS));
  return parsed.hostname.replace(/^www\./, '');
}
