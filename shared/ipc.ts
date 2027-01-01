import type { AiApi } from './ai';
import type { AiSiteApi } from './ai-sites';
import type { AdBlockApi } from './adblock';
import type { BackupApi } from './backup';
import type { BookmarkNode, LibraryApi } from './library';
import type { MediaApi } from './media';
import type { ExtensionsApi } from './extensions';
import type { NewsApi } from './news';
import type { PasswordsApi } from './passwords';
import type { PrivacyApi } from './privacy';
import type { SettingsApi } from './settings-api';
import type { SyncApi } from './sync/api';
import type { TranslateApi } from './translate';
import type { ToolsApi } from './tools';
import type { UpdateApi } from './update-api';
import type { ContentInsets, Platform, SearchEngineList, Suggestion, WindowState } from './types';

/** Lệnh không cần tham số, gọi qua kênh `command`. */
export const COMMANDS = [
  'ui-ready',
  'new-tab', 'new-window', 'new-private-window', 'restore-tab', 'back', 'forward', 'reload', 'stop', 'home',
  'minimize', 'toggle-maximize', 'close-window', 'show-main-menu', 'focus-page', 'toggle-bookmarks-bar',
  'open-settings', 'zoom-in', 'zoom-out', 'zoom-reset', 'print', 'save-pdf', 'open-pdf', 'view-source', 'toggle-dev-tools', 'toggle-fullscreen', 'open-anyway', 'leave-blocked',
  'toggle-reader', 'toggle-split', 'toggle-pip', 'screenshot-visible', 'screenshot-whole', 'screenshot-copy'
] as const;
export type Command = (typeof COMMANDS)[number];

/** Lệnh áp dụng cho một tab, gọi qua kênh `tab-command`. */
export const TAB_COMMANDS = ['activate', 'close', 'toggle-mute', 'show-menu'] as const;
export type TabCommand = (typeof TAB_COMMANDS)[number];

export type UiEvent =
  | 'focus-address' | 'reset-address' | 'edit-bookmark' | 'open-find' | 'find-next' | 'find-previous'
  | 'open-profiles' | 'open-clear-data' | 'open-sync' | 'open-passwords' | 'open-extensions' | 'open-autofill'
  | 'search-tabs' | `edit-group:${string}`
  | 'panel-bookmarks' | 'panel-history' | 'panel-downloads' | 'panel-ai' | 'show-ai'
  | `edit-node:${BookmarkNode['type']}:${number}`;

export const CHANNELS = {
  getState: 'webcrm:get-state',
  command: 'webcrm:command',
  tabCommand: 'webcrm:tab-command',
  moveTab: 'webcrm:move-tab',
  navigate: 'webcrm:navigate',
  suggest: 'webcrm:suggest',
  setInsets: 'webcrm:set-insets',
  setOverlay: 'webcrm:set-overlay',
  dismissNotice: 'webcrm:dismiss-notice',
  openPopup: 'webcrm:open-popup',
  enginesList: 'webcrm:engines-list',
  enginesSetDefault: 'webcrm:engines-set-default',
  enginesSave: 'webcrm:engines-save',
  enginesRemove: 'webcrm:engines-remove',
  stateChanged: 'webcrm:state-changed',
  uiEvent: 'webcrm:ui-event'
} as const;

export interface EngineInput {
  /** Bỏ trống khi thêm mới. */
  id?: string;
  name: string;
  searchUrl: string;
}

/** API duy nhất mà giao diện điều khiển nhìn thấy. Trang web KHÔNG có API này. */
export interface WebCrmApi extends LibraryApi, PrivacyApi, SettingsApi, UpdateApi, NewsApi, SyncApi, MediaApi, ExtensionsApi, AiApi, AiSiteApi, PasswordsApi, TranslateApi, ToolsApi, AdBlockApi, BackupApi {
  platform: Platform;
  getState(): Promise<WindowState>;
  command(name: Command): Promise<void>;
  tabCommand(name: TabCommand, tabId: string): Promise<void>;
  moveTab(tabId: string, index: number): Promise<void>;
  navigate(input: string, newTab?: boolean): Promise<void>;
  /** `online` = false: chỉ lấy từ dấu trang và lịch sử trên máy. */
  suggest(input: string, online?: boolean): Promise<Suggestion[]>;
  setInsets(insets: ContentInsets): Promise<void>;
  setOverlay(open: boolean): Promise<void>;
  dismissNotice(id: string): Promise<void>;
  openPopup(noticeId: string): Promise<void>;
  engines: {
    list(): Promise<SearchEngineList>;
    setDefault(id: string): Promise<SearchEngineList>;
    save(input: EngineInput): Promise<SearchEngineList>;
    remove(id: string): Promise<SearchEngineList>;
  };
  onState(listener: (state: WindowState) => void): () => void;
  onUiEvent(listener: (event: UiEvent) => void): () => void;
}
