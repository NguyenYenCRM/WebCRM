import { safeStorage } from 'electron';
import { resolveInput } from '../../../shared/address';
import type { PasswordInput, PasswordReport } from '../../../shared/passwords';
import type { PasswordRecord, ProfileStore } from '../../database';
import { webOrigin } from '../permission-manager';
import type { CsvEntry } from './csv';
import { isWeak, siteOf } from './rules';

export const MAX_PASSWORD = 1000;
const NO_KEYS = 'Máy này chưa có nơi giữ khóa an toàn nên WebCRM không lưu mật khẩu. Trên Ubuntu, hãy cài và mở khóa GNOME Keyring.';

/** Máy không có chuỗi khóa thì WebCRM không lưu, thay vì lưu ở dạng ai mở file cũng đọc được. */
export const canStore = (): boolean => safeStorage.isEncryptionAvailable();

function seal(password: string): string {
  if (!canStore()) throw new Error(NO_KEYS);
  if (!password || password.length > MAX_PASSWORD) throw new Error('Hãy nhập mật khẩu.');
  return safeStorage.encryptString(password).toString('base64');
}

/** Giải mã; null khi khóa của hệ điều hành đã đổi hoặc người dùng từ chối đưa khóa. */
export function unseal({ sealed }: PasswordRecord): string | null {
  try {
    return safeStorage.decryptString(Buffer.from(sealed, 'base64'));
  } catch {
    return null;
  }
}

function originFrom(address: string): string {
  const resolved = resolveInput(address.trim());
  const origin = resolved?.kind === 'url' ? webOrigin(resolved.url) : null;
  if (!origin) throw new Error('Hãy nhập địa chỉ trang, ví dụ facebook.com');
  return origin;
}

export function saveByHand({ passwords }: ProfileStore, { id, address, username, password }: PasswordInput): void {
  const origin = originFrom(address);
  if (id === undefined) passwords.add({ origin, username, sealed: seal(password ?? '') });
  else passwords.update(id, { origin, username, ...(password ? { sealed: seal(password) } : {}) });
}

/** Lưu từ trang đăng nhập: cùng trang và cùng tên đăng nhập thì thay mật khẩu. */
export function saveLogin({ passwords }: ProfileStore, origin: string, username: string, password: string): void {
  const existing = passwords.find(origin, username);
  const sealed = seal(password);
  const { id } = existing ? passwords.update(existing.id, { sealed }) : passwords.add({ origin, username, sealed });
  passwords.touch(id);
}

export function inspect({ passwords }: ProfileStore): PasswordReport {
  const report: PasswordReport = { weak: [], reused: [], unreadable: [] };
  const uses = new Map<string, { id: number; site: string }[]>();
  for (const record of passwords.list()) {
    const password = unseal(record);
    if (password === null) {
      report.unreadable.push(record.id);
      continue;
    }
    if (isWeak(password)) report.weak.push(record.id);
    uses.set(password, [...(uses.get(password) ?? []), { id: record.id, site: siteOf(record.origin) }]);
  }
  for (const group of uses.values()) if (new Set(group.map((g) => g.site)).size > 1) report.reused.push(...group.map((g) => g.id));
  return report;
}

export interface ImportSummary { added: number; same: number; different: number; skipped: number }

/** Tài khoản đã có trong WebCRM được giữ nguyên, kể cả khi mật khẩu trong file khác. */
export function importEntries({ passwords }: ProfileStore, entries: CsvEntry[]): ImportSummary {
  const summary: ImportSummary = { added: 0, same: 0, different: 0, skipped: 0 };
  passwords.together(() => {
    for (const { url, username, password } of entries) {
      const origin = webOrigin(url.trim());
      if (!origin || !password || password.length > MAX_PASSWORD) {
        summary.skipped++;
        continue;
      }
      const existing = passwords.find(origin, username);
      if (existing) summary[unseal(existing) === password ? 'same' : 'different']++;
      else {
        passwords.add({ origin, username, sealed: seal(password) });
        summary.added++;
      }
    }
  });
  return summary;
}

export function exportEntries({ passwords }: ProfileStore): { entries: CsvEntry[]; unreadable: number } {
  const all = passwords.list().map((r) => ({ url: `${r.origin}/`, username: r.username, password: unseal(r) }));
  const entries = all.filter((e): e is CsvEntry => e.password !== null);
  return { entries, unreadable: all.length - entries.length };
}
