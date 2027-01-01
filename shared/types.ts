/** Kiểu dữ liệu dùng chung giữa main, preload và renderer. Không import Electron ở đây. */

import type { ExtensionsState } from './extensions';
import type { SafetyCategory } from './safety';
import type { PasswordState } from './passwords';
import type { PermissionPrompt, ProfileInfo } from './privacy';
import type { MediaState } from './media';
import type { Preferences } from './settings';
import type { TranslationState } from './translate';
import type { PageRequest, TabGroup } from './tools';
import type { UpdateState } from './update-api';

export type Platform = 'darwin' | 'win32' | 'linux';

export interface TabError {
  code: number;
  description: string;
  url: string;
  kind: 'network' | 'certificate' | 'crashed' | 'blocked';
  /** Lý do bị chặn, khi kind là 'blocked'. */
  category?: SafetyCategory;
  /** Đang kiểm tra xem mạng có chặn DNS không, hoặc đã mở lại bằng DNS bảo mật mà vẫn lỗi. */
  dns?: 'checking' | 'tried';
}

export interface TabState {
  id: string;
  title: string;
  /** URL hiển thị; chuỗi rỗng khi là trang tab mới. */
  url: string;
  favicon: string | null;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  pinned: boolean;
  /** Mã nhóm chứa tab này. */
  group: string | null;
  /** Đang ngủ: chưa tải trang cho tới khi được mở. */
  asleep: boolean;
  /** Đang hiện chế độ đọc. */
  reader: boolean;
  audible: boolean;
  muted: boolean;
  error: TabError | null;
  /** Trang do giao diện vẽ thay cho website. */
  page: InternalPage | null;
  /** Phần trăm thu phóng. */
  zoom: number;
  /** Kết quả tìm trong trang; null khi không tìm. */
  find: { matches: number; active: number } | null;
}

export type Panel = 'bookmarks' | 'history' | 'downloads' | 'ai';
export type InternalPage = 'newtab' | 'settings';

export interface Notice {
  id: string;
  text: string;
  /** Có khi thông báo đi kèm một cửa sổ bật lên bị chặn mà người dùng có thể tự mở. */
  popupUrl?: string;
  /** Có khi thông báo dẫn tới một bảng bên cạnh. */
  panel?: Panel;
  /** Bản WebCRM mới đã tải xong. `open`: cài ngay được. `view`: dẫn tới mục cập nhật. */
  update?: 'open' | 'view';
}

export interface WindowState {
  tabs: TabState[];
  activeTabId: string | null;
  groups: TabGroup[];
  /** Hai tab đang hiện cạnh nhau. */
  split: { left: string; right: string } | null;
  /** Câu hỏi đang chờ của tab đang mở. */
  request: PageRequest | null;
  canRestoreTab: boolean;
  maximized: boolean;
  fullscreen: boolean;
  isPrivate: boolean;
  profile: ProfileInfo;
  /** Yêu cầu quyền đang chờ của tab đang mở. */
  permissionPrompt: PermissionPrompt | null;
  passwords: PasswordState;
  notices: Notice[];
  /** Mã dấu trang của trang đang mở, hoặc null. */
  bookmarkId: number | null;
  prefs: Preferences;
  update: UpdateState;
  /** Các file đang tải: số lượng và phần đã xong (0..1, null khi chưa biết). */
  downloading: { count: number; progress: number | null };
  media: MediaState;
  /** Việc dịch trang của tab đang mở. */
  translation: TranslationState;
  extensions: ExtensionsState;
}

export interface SearchEngine {
  id: string;
  name: string;
  /** Mẫu URL chứa %s ở vị trí từ khóa. */
  searchUrl: string;
  /** Mẫu URL gợi ý theo định dạng OpenSearch JSON, hoặc null nếu không có. */
  suggestUrl: string | null;
  builtin: boolean;
}

export interface SearchEngineList {
  engines: SearchEngine[];
  defaultId: string;
}

export interface Suggestion {
  kind: 'url' | 'search' | 'history' | 'bookmark';
  text: string;
  /** Nội dung sẽ được gửi vào thanh địa chỉ khi chọn. */
  value: string;
  detail?: string;
}

export interface ContentInsets {
  top: number;
  left: number;
  right: number;
  bottom: number;
}
