/** Kênh IPC và API của cài đặt. Preload nạp file này nên nó không được kéo theo thư viện nào. */
import type { NewTabData, PreferenceKey, Preferences, RemovedFavorite, SiteData } from './settings';

export const SETTINGS_CHANNELS = {
  set: 'webcrm:settings-set',
  image: 'webcrm:settings-image',
  setImage: 'webcrm:settings-set-image',
  newTab: 'webcrm:newtab-data',
  shortcutSave: 'webcrm:shortcut-save',
  shortcutRemove: 'webcrm:shortcut-remove',
  shortcutReorder: 'webcrm:shortcut-reorder',
  favoriteRemove: 'webcrm:favorite-remove',
  favoriteRestore: 'webcrm:favorite-restore',
  recentHide: 'webcrm:recent-hide',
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
  newTab: {
    data(): Promise<NewTabData>;
    /** `id` null để thêm mới. */
    saveShortcut(id: number | null, title: string, address: string): Promise<void>;
    removeShortcut(id: number): Promise<void>;
    reorderShortcuts(ids: number[]): Promise<void>;
    /** Xóa hẳn dấu trang; kết quả dùng để hoàn tác. */
    removeFavorite(id: number): Promise<RemovedFavorite>;
    restoreFavorite(removed: RemovedFavorite): Promise<void>;
    /** Bỏ một website khỏi "Truy cập gần đây" cho tới lần vào sau. Lịch sử vẫn còn. */
    hideRecent(url: string, hidden: boolean): Promise<void>;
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
