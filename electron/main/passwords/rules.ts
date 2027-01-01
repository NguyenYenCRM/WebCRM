import { getDomain } from 'tldts';

/** Tên miền chính. Trang dùng chung tên miền như github.io được coi là các trang khác nhau. */
export function siteOf(origin: string): string {
  const { hostname, host } = new URL(origin);
  return getDomain(hostname, { allowPrivateDomains: true }) ?? host;
}

/**
 * exact: đúng địa chỉ đã lưu, được tự điền. related: cùng tên miền chính, chỉ điền khi người dùng chọn.
 * Mật khẩu lưu ở https không bao giờ được đưa cho trang http.
 */
export function match(saved: string, page: string): 'exact' | 'related' | null {
  if (saved === page) return 'exact';
  const [a, b] = [new URL(saved), new URL(page)];
  if (b.protocol !== 'https:') return null;
  const site = getDomain(b.hostname, { allowPrivateDomains: true });
  return site !== null && site === getDomain(a.hostname, { allowPrivateDomains: true }) ? 'related' : null;
}

/** Trên http, người khác trong cùng mạng có thể chèn mã vào trang để lấy mật khẩu vừa tự điền. */
export function isSecure(origin: string): boolean {
  const { protocol, hostname } = new URL(origin);
  return protocol === 'https:' || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '[::1]' || /^127(\.\d+){3}$/.test(hostname);
}

const COMMON = /^(?:password|matkhau|qwerty|iloveyou|admin|welcome|abc|abcd|anhyeuem|emyeuanh)\W?\d*$/i;

export function isWeak(password: string): boolean {
  if (password.length < 8 || COMMON.test(password) || /^(.)\1*$/.test(password)) return true;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/].filter((k) => k.test(password)).length;
  return kinds === 1 && password.length < 14;
}

// Bỏ các ký tự dễ đọc nhầm: l, I, O, 0, 1.
const SETS = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '-_!@#'];

/** Số ngẫu nhiên an toàn trong 0..max-1, không lệch về phía nào. */
function randomInt(max: number): number {
  const limit = Math.floor(2 ** 32 / max) * max;
  for (const box = new Uint32Array(1); ;) if (crypto.getRandomValues(box)[0]! < limit) return box[0]! % max;
}

export function generatePassword(length = 16): string {
  const all = SETS.join('');
  const pick = (set: string): string => set[randomInt(set.length)]!;
  const chars = [...SETS.map(pick), ...Array.from({ length: length - SETS.length }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}
