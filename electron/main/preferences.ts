import type { SettingsRepository } from '../database';
import { DEFAULT_PREFERENCES, parsePreference, PREFERENCE_KEYS, type PreferenceKey, type Preferences } from '../../shared/settings';

/** Cài đặt của một hồ sơ, giữ sẵn trong bộ nhớ vì trạng thái cửa sổ được gửi rất thường xuyên. */
export class PreferenceStore {
  private values: Preferences = { ...DEFAULT_PREFERENCES };

  constructor(private settings: SettingsRepository) {
    for (const key of PREFERENCE_KEYS) {
      // Giá trị do phiên bản khác ghi mà không hiểu được thì dùng mặc định.
      const saved = parsePreference(key, settings.get<unknown>(key, undefined));
      if (saved !== undefined) this.values = { ...this.values, [key]: saved };
    }
  }

  all(): Preferences {
    return this.values;
  }

  get<K extends PreferenceKey>(key: K): Preferences[K] {
    return this.values[key];
  }

  set(key: PreferenceKey, value: unknown): void {
    const parsed = parsePreference(key, value);
    if (parsed === undefined) {
      throw new Error(key === 'general.homepage' ? 'Địa chỉ trang chủ không hợp lệ.' : 'Giá trị cài đặt không hợp lệ.');
    }
    this.settings.set(key as string, parsed);
    if (key === 'general.startup') this.settings.set('session.restoreOnStartup', parsed === 'restore');
    this.values = { ...this.values, [key]: parsed };
  }
}
