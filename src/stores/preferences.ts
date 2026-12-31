import type { PreferenceKey, Preferences } from '../../shared/settings';
import { useBrowserStore } from './browser-store';

export function usePreference<K extends PreferenceKey>(key: K): Preferences[K] {
  return useBrowserStore((s) => s.prefs[key]);
}

export const setPreference = <K extends PreferenceKey>(key: K, value: Preferences[K]): Promise<void> =>
  window.webcrm.settings.set(key, value);
