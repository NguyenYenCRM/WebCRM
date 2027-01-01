/** Kiểu dữ liệu và API của hồ sơ, quyền website và xóa dữ liệu duyệt web. */
import type { HistoryRange } from './library';

export const AVATARS = ['user', 'briefcase', 'graduation', 'home', 'church', 'book', 'music', 'heart', 'leaf', 'star'] as const;
export type Avatar = (typeof AVATARS)[number];

export interface ProfileInfo {
  id: string;
  name: string;
  avatar: Avatar;
}

export const SITE_PERMISSIONS = [
  'camera', 'microphone', 'geolocation', 'notifications', 'popups', 'clipboard-read', 'midi'
] as const;
export type SitePermission = (typeof SITE_PERMISSIONS)[number];
export type Decision = 'allow' | 'deny' | 'ask';
export const DECISIONS: readonly Decision[] = ['ask', 'allow', 'deny'];

export interface PermissionPrompt {
  id: string;
  host: string;
  permissions: SitePermission[];
}

export interface SiteSetting {
  origin: string;
  permission: SitePermission;
  decision: Decision;
}

export const DATA_KINDS = ['history', 'downloads', 'cookies', 'cache', 'permissions', 'passwords'] as const;
export type DataKind = (typeof DATA_KINDS)[number];

export const PRIVACY_CHANNELS = {
  profilesList: 'webcrm:profiles-list',
  profilesOpen: 'webcrm:profiles-open',
  profilesCreate: 'webcrm:profiles-create',
  profilesUpdate: 'webcrm:profiles-update',
  profilesRemove: 'webcrm:profiles-remove',
  profilesMenu: 'webcrm:profiles-menu',
  permissionAnswer: 'webcrm:permission-answer',
  permissionSite: 'webcrm:permission-site',
  permissionList: 'webcrm:permission-list',
  permissionSet: 'webcrm:permission-set',
  clearData: 'webcrm:clear-data',
  clearSite: 'webcrm:clear-site'
} as const;

export interface PrivacyApi {
  profiles: {
    list(): Promise<ProfileInfo[]>;
    open(id: string): Promise<void>;
    create(name: string, avatar: Avatar): Promise<void>;
    update(id: string, name: string, avatar: Avatar): Promise<void>;
    /** Trả về false khi người dùng hủy. */
    remove(id: string): Promise<boolean>;
    showMenu(): Promise<void>;
  };
  permissions: {
    /** `dismiss`: từ chối lần này, lần sau hỏi lại. */
    answer(promptId: string, answer: 'allow' | 'deny' | 'dismiss'): Promise<void>;
    /** Quyền của website đang mở; null khi không phải trang web. */
    currentSite(): Promise<SiteSetting[] | null>;
    /** Mọi quyết định đã lưu của hồ sơ. */
    list(): Promise<SiteSetting[]>;
    set(origin: string, permission: SitePermission, decision: Decision): Promise<void>;
  };
  privacy: {
    clear(kinds: DataKind[], historyRange: HistoryRange): Promise<void>;
    /** Xóa cookie và dữ liệu của website đang mở rồi tải lại trang. */
    clearCurrentSite(): Promise<boolean>;
  };
}
