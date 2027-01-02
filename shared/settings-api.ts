/** Kênh IPC và API của cài đặt. Preload nạp file này nên nó không được kéo theo thư viện nào. */
import type { PreferenceKey, Preferences, SiteData } from './settings';

export const SETTINGS_CHANNELS = {
  set: 'webcrm:settings-set',
  image: 'webcrm:settings-image',
  setImage: 'webcrm:settings-set-image',
  sitesList: 'webcrm:sites-list',
  sitesRemove: 'webcrm:sites-remove',
  find: 'webcrm:find',
  findStop: 'webcrm:find-stop'
} as const;

export interface SettingsApi {
  settings: {
    set<K extends PreferenceKey>(key: K, value: Preferences[K]): Promise<void>;
    backgroundImage(): Promise<string | null>;
    setBackgroundImage(image: string): Promise<void>;
  };
  sites: {
    list(): Promise<SiteData[]>;
    remove(site: string): Promise<void>;
  };
  find: {
    /** `fresh` khi từ khóa vừa đổi; nếu không thì chuyển sang kết quả kế tiếp. */
    run(text: string, options: { forward: boolean; fresh: boolean }): Promise<void>;
    stop(): Promise<void>;
  };
}
