import type { AdBlocker } from './adblock/ad-blocker';
import type { NavigationEntry, WebContents } from 'electron';
import type { SearchEngineList } from '../../shared/types';
import type { TabGroup } from '../../shared/tools';
import type { Avatar } from '../../shared/privacy';
import type { ProfileStore } from '../database';
import type { DownloadTracker } from './download-tracker';
import type { ExtensionManager } from './extensions/manager';
import type { PreferenceStore } from './preferences';
import type { EngineInput } from '../../shared/ipc';

export interface ClosedTab {
  entries: NavigationEntry[];
  index: number;
  title: string;
  pinned: boolean;
  position: number;
}

export interface SavedWindow {
  bounds: { x: number; y: number; width: number; height: number } | null;
  maximized: boolean;
  tabs: { entries: NavigationEntry[]; index: number; title: string; pinned: boolean; group?: string }[];
  groups?: TabGroup[];
  activeIndex: number;
}

export interface PageMatch {
  url: string;
  title: string;
}

/**
 * Chỗ gắn phần dữ liệu. Mỗi hồ sơ có MỘT đối tượng riêng nên không thể lẫn dữ liệu
 * giữa các hồ sơ. Tiến trình main chỉ gọi qua giao diện này, không gọi thẳng SQLite.
 * Bản thực hiện là SqliteProfileData.
 */
export interface ProfileDataPort {
  /** Bắt đầu ghi lịch sử cho một tab vừa tạo. */
  trackHistory(contents: WebContents): void;
  searchHistory(text: string, limit: number): PageMatch[];
  searchBookmarks(text: string, limit: number): PageMatch[];

  listEngines(): SearchEngineList;
  setDefaultEngine(id: string): void;
  saveEngine(input: EngineInput): void;
  removeEngine(id: string): void;

  pushClosedTab(tab: ClosedTab): void;
  /** Không có `id`: tab đóng gần nhất. */
  popClosedTab(id?: number): ClosedTab | null;
  closedTabCount(): number;

  /** Gọi đúng một lần khi mở hồ sơ, trước saveSession đầu tiên. `always`: mở lại tab dù cài đặt khởi động là tab mới. */
  loadSession(always?: boolean): SavedWindow[];
  saveSession(windows: SavedWindow[], cleanExit: boolean): void;
}

export interface ProfileContext {
  id: string;
  name: string;
  avatar: Avatar;
  /** Partition của Electron Session: cookie, cache và storage tách theo hồ sơ. */
  partition: string;
  isPrivate: boolean;
  data: ProfileDataPort;
  /** Kho đầy đủ của hồ sơ: dấu trang, lịch sử, cài đặt... */
  store: ProfileStore;
  downloads: DownloadTracker;
  prefs: PreferenceStore;
  adblock: AdBlocker;
  /** null ở phiên riêng tư: tiện ích không bao giờ chạy trong đó. */
  extensions: ExtensionManager | null;
}
