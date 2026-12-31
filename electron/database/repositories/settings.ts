import { DataError } from '../errors';
import type { ProfileContext } from '../profile-context';

/** Các cài đặt mà phần dữ liệu và tải xuống dùng tới, cùng giá trị mặc định. */
export const SETTING_DEFAULTS = {
  /** null: dùng app.getPath('downloads'). */
  'downloads.directory': null as string | null,
  'downloads.askBeforeSave': false as boolean,
  'downloads.showNotification': true as boolean,
  'bookmarks.showBar': true as boolean,
  'session.restoreOnStartup': true as boolean,
};

export type KnownSettings = typeof SETTING_DEFAULTS;

const KEY = /^[a-zA-Z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)*$/;
const MAX_VALUE = 1_000_000;

export class SettingsRepository {
  readonly #ctx: ProfileContext;

  constructor(ctx: ProfileContext) {
    this.#ctx = ctx;
  }

  get<K extends keyof KnownSettings>(key: K): KnownSettings[K];
  /** Khóa khác (theme, ngôn ngữ...) lưu được ngay, không cần đổi cấu trúc bảng. */
  get<T>(key: string, fallback: T): T;
  get(key: string, fallback?: unknown): unknown {
    const row = this.#ctx.db.get<{ value: string }>(
      'SELECT value FROM settings WHERE profile_id = $profile AND key = $key',
      { profile: this.#ctx.profileId, key: this.#key(key) },
    );
    if (row) return JSON.parse(row.value);
    return Object.hasOwn(SETTING_DEFAULTS, key)
      ? SETTING_DEFAULTS[key as keyof KnownSettings]
      : fallback;
  }

  all(): Record<string, unknown> {
    const rows = this.#ctx.db.all<{ key: string; value: string }>(
      'SELECT key, value FROM settings WHERE profile_id = $profile',
      { profile: this.#ctx.profileId },
    );
    return {
      ...SETTING_DEFAULTS,
      ...Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value)])),
    };
  }

  set<K extends keyof KnownSettings>(key: K, value: KnownSettings[K]): void;
  set(key: string, value: unknown): void;
  set(key: string, value: unknown): void {
    const json = JSON.stringify(value);
    if (json === undefined || json.length > MAX_VALUE) {
      throw new DataError('VALIDATION', `Giá trị của cài đặt ${key} không lưu được.`);
    }
    if (Object.hasOwn(SETTING_DEFAULTS, key)) this.#checkKnown(key as keyof KnownSettings, value);
    this.#ctx.db.run(
      `INSERT INTO settings (profile_id, key, value, updated_at) VALUES ($profile, $key, $value, $now)
       ON CONFLICT DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      { profile: this.#ctx.profileId, key: this.#key(key), value: json, now: this.#ctx.now() },
    );
  }

  /** Trả cài đặt về mặc định. */
  reset(key: string): void {
    this.#ctx.db.run('DELETE FROM settings WHERE profile_id = $profile AND key = $key', {
      profile: this.#ctx.profileId,
      key: this.#key(key),
    });
  }

  #key(key: unknown): string {
    if (typeof key !== 'string' || key.length > 100 || !KEY.test(key)) {
      throw new DataError('VALIDATION', 'Tên cài đặt không hợp lệ.');
    }
    return key;
  }

  #checkKnown(key: keyof KnownSettings, value: unknown): void {
    const fallback = SETTING_DEFAULTS[key];
    const ok = fallback === null ? value === null || typeof value === 'string' : typeof value === typeof fallback;
    if (!ok) throw new DataError('VALIDATION', `Giá trị của cài đặt ${key} sai kiểu.`);
  }
}
