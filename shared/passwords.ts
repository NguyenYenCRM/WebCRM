/** Kiểu dữ liệu và API của phần lưu mật khẩu, dành cho giao diện WebCRM. */

/** Một tài khoản có thể điền vào trang đang mở. */
export interface AccountChoice {
  id: number;
  username: string;
  host: string;
}

export interface PasswordPrompt {
  id: string;
  host: string;
  username: string;
  /** Tài khoản đã lưu, mật khẩu vừa gõ thì khác. */
  update: boolean;
}

export interface PasswordState {
  prompt: PasswordPrompt | null;
  /** Tài khoản dùng được cho ô đăng nhập của tab đang mở. */
  accounts: AccountChoice[];
  /** Danh sách thả xuống ngay dưới ô vừa bấm, tính theo điểm ảnh của cửa sổ. */
  picker: { x: number; y: number; width: number; kind: 'accounts' | 'generate' } | null;
}
export const NO_PASSWORDS: PasswordState = { prompt: null, accounts: [], picker: null };

export interface SavedPassword extends AccountChoice {
  origin: string;
  /** Tên miền chính, dùng để gom các tài khoản cùng trang. */
  site: string;
  icon: string | null;
  updatedAt: number;
}

export interface PasswordList {
  items: SavedPassword[];
  never: string[];
  /** false khi máy không có nơi giữ khóa: WebCRM không lưu mật khẩu ở dạng ai cũng đọc được. */
  available: boolean;
}

export interface PasswordInput {
  /** Bỏ trống khi thêm mới. */
  id?: number;
  address: string;
  username: string;
  /** Bỏ trống khi sửa mà giữ mật khẩu cũ. */
  password?: string;
}

export interface PasswordReport {
  weak: number[];
  reused: number[];
  /** Không giải mã được, thường vì khóa của hệ điều hành đã đổi. */
  unreadable: number[];
}

export const PASSWORD_ANSWERS = ['save', 'never', 'dismiss'] as const;
export type PasswordAnswer = (typeof PASSWORD_ANSWERS)[number];

export const PASSWORD_CHANNELS = {
  list: 'webcrm:passwords-list',
  reveal: 'webcrm:passwords-reveal',
  copy: 'webcrm:passwords-copy',
  edit: 'webcrm:passwords-edit',
  save: 'webcrm:passwords-save',
  remove: 'webcrm:passwords-remove',
  allowSite: 'webcrm:passwords-allow-site',
  check: 'webcrm:passwords-check',
  generate: 'webcrm:passwords-generate',
  importCsv: 'webcrm:passwords-import',
  exportCsv: 'webcrm:passwords-export',
  answer: 'webcrm:passwords-answer',
  fill: 'webcrm:passwords-fill',
  fillGenerated: 'webcrm:passwords-fill-generated',
  closePicker: 'webcrm:passwords-close-picker'
} as const;

export interface PasswordsApi {
  passwords: {
    /** Danh sách không kèm mật khẩu. */
    list(): Promise<PasswordList>;
    /** Hỏi mật khẩu đăng nhập máy trước; null khi người dùng thôi. */
    reveal(id: number): Promise<string | null>;
    copy(id: number): Promise<boolean>;
    /** Hỏi mật khẩu đăng nhập máy trước khi mở phần sửa; sau đó `save` được lưu một lần mà không hỏi nữa. */
    edit(id: number): Promise<boolean>;
    save(input: PasswordInput): Promise<void>;
    remove(id: number): Promise<boolean>;
    /** Cho phép hỏi lưu trở lại ở website này. */
    allowSite(origin: string): Promise<void>;
    check(): Promise<PasswordReport>;
    generate(): Promise<string>;
    importCsv(): Promise<string | null>;
    exportCsv(): Promise<string | null>;
    answer(promptId: string, answer: PasswordAnswer, username: string): Promise<void>;
    fill(id: number): Promise<void>;
    fillGenerated(): Promise<void>;
    closePicker(): Promise<void>;
  };
}
