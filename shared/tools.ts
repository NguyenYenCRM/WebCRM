/** Nhóm tab, chia đôi màn hình, chế độ đọc, chia sẻ màn hình, đăng nhập HTTP, điền sẵn và trình duyệt mặc định. Preload nạp file này. */

export const GROUP_COLORS = ['blue', 'red', 'amber', 'green', 'pink', 'violet', 'cyan', 'slate'] as const;
export type GroupColor = (typeof GROUP_COLORS)[number];
export const GROUP_NAME_MAX = 40;

export interface TabGroup {
  id: string;
  name: string;
  color: GroupColor;
  collapsed: boolean;
}

export interface ReaderRun {
  text: string;
  bold?: true;
  italic?: true;
  href?: string;
}
export type ReaderBlock =
  | { type: 'heading' | 'text' | 'quote' | 'item'; runs: ReaderRun[] }
  | { type: 'code'; text: string }
  /** Ảnh được tải riêng qua `readerImage` bằng vị trí của khối này. */
  | { type: 'image'; alt: string };
export interface ReaderArticle {
  title: string;
  byline: string;
  site: string;
  /** Mã ngôn ngữ của bài, rỗng khi không biết. */
  lang: string;
  blocks: ReaderBlock[];
}

export interface ScreenSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  thumbnail: string;
}

/** Câu hỏi của trang đang mở mà người dùng phải trả lời trong một hộp thoại của WebCRM. */
export type PageRequest = { id: string; host: string } & (
  | { kind: 'screen'; sources: ScreenSource[]; canShareAudio: boolean }
  | { kind: 'login'; proxy: boolean; secure: boolean }
);
/** null là từ chối. */
export type RequestAnswer = { source: string; audio: boolean } | { username: string; password: string } | null;

/** Các ô điền được; thứ tự này cũng là thứ tự hiện trong cài đặt. */
export const PERSON_FIELDS = ['name', 'phone', 'email', 'company', 'street', 'ward', 'district', 'city', 'postcode', 'country'] as const;
export type PersonField = (typeof PERSON_FIELDS)[number];
export type Person = { id: string } & Record<PersonField, string>;
export const PERSON_FIELD_MAX = 200;
export const PEOPLE_MAX = 10;
export const PERSON_LABELS: Record<PersonField, string> = {
  name: 'Họ và tên', phone: 'Điện thoại', email: 'Email', company: 'Cơ quan, tổ chức', street: 'Số nhà, đường',
  ward: 'Phường, xã', district: 'Quận, huyện', city: 'Tỉnh, thành phố', postcode: 'Mã bưu chính', country: 'Quốc gia'
};

export interface ImportSource {
  id: string;
  label: string;
  /** Email đang đăng nhập ở đó, để người dùng nhận ra trình duyệt của mình. */
  email?: string | undefined;
}
export interface ClosedTabInfo {
  id: number;
  title: string;
  url: string;
}

export const TOOLS_CHANNELS = {
  groupUpdate: 'webcrm:group-update',
  groupToggle: 'webcrm:group-toggle',
  groupMenu: 'webcrm:group-menu',
  closedTabs: 'webcrm:closed-tabs',
  reopenTab: 'webcrm:reopen-tab',
  reader: 'webcrm:reader',
  readerImage: 'webcrm:reader-image',
  answer: 'webcrm:request-answer',
  people: 'webcrm:people',
  savePeople: 'webcrm:people-save',
  importSources: 'webcrm:import-sources',
  importFrom: 'webcrm:import-from',
  isDefault: 'webcrm:default-browser',
  makeDefault: 'webcrm:default-browser-set',
  acceleration: 'webcrm:acceleration',
  setAcceleration: 'webcrm:acceleration-set',
  reset: 'webcrm:settings-reset'
} as const;

export interface ToolsApi {
  groups: {
    update(id: string, name: string, color: GroupColor): Promise<void>;
    toggle(id: string): Promise<void>;
    showMenu(id: string): Promise<void>;
  };
  tools: {
    closedTabs(): Promise<ClosedTabInfo[]>;
    reopenTab(id: number): Promise<void>;
    /** Bài đang đọc ở tab đang mở. */
    reader(): Promise<ReaderArticle | null>;
    readerImage(block: number): Promise<string | null>;
    answer(requestId: string, answer: RequestAnswer): Promise<void>;
    people(): Promise<Person[]>;
    savePeople(people: Person[]): Promise<void>;
    importSources(): Promise<ImportSource[]>;
    importFrom(id: string): Promise<string>;
    /** null khi hệ điều hành không cho biết. */
    isDefaultBrowser(): Promise<boolean | null>;
    makeDefaultBrowser(): Promise<void>;
    acceleration(): Promise<boolean>;
    setAcceleration(on: boolean): Promise<void>;
    /** Trả về false khi người dùng hủy. */
    resetSettings(): Promise<boolean>;
  };
}
