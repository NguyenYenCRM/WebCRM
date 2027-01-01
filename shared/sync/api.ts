/** Kênh IPC và API của việc đồng bộ. Preload nạp file này nên nó không được kéo theo thư viện nào. */
export const SYNC_CHANNELS = {
  state: 'webcrm:sync-state', signIn: 'webcrm:sync-sign-in',
  methods: 'webcrm:sync-methods', signInWith: 'webcrm:sync-sign-in-with', cancelSignIn: 'webcrm:sync-sign-in-cancel',
  sendCode: 'webcrm:sync-send-code', signInWithCode: 'webcrm:sync-sign-in-code',
  signOut: 'webcrm:sync-sign-out', choosePhoto: 'webcrm:sync-choose-photo', resetPhoto: 'webcrm:sync-reset-photo', now: 'webcrm:sync-now', setServer: 'webcrm:sync-set-server'
} as const;

export interface AccountPhoto {
  /** Địa chỉ data:. */
  image: string;
  chosen: boolean;
}

export interface SyncState {
  /** null: chưa có máy chủ nào. `builtin`: đi kèm bản cài, người dùng không sửa được. */
  server: { url: string; builtin: boolean } | null;
  /** Email đang đăng nhập, hoặc null. */
  email: string | null;
  /** `expired`: phải đăng nhập lại. `waiting`: lần gần nhất không xong, sẽ tự thử lại. */
  status: 'signed-out' | 'expired' | 'syncing' | 'synced' | 'waiting';
  lastSyncedAt: number | null;
  error: string | null;
  /** Ảnh của chủ tài khoản. `chosen`: người dùng tự chọn, không phải lấy tự động. */
  photo: AccountPhoto | null;
  /** Những trình duyệt mà dấu trang vừa được tự lấy vào tài khoản mới. */
  filledFrom: string[];
}

/** `elsewhere`: tài khoản được mở trong cửa sổ của hồ sơ riêng, hồ sơ này giữ nguyên. */
export type SignInResult = 'signed-in' | 'elsewhere';

export const PROVIDERS = ['google', 'microsoft'] as const;
export type Provider = (typeof PROVIDERS)[number];
export interface SignInMethods {
  password: boolean;
  /** Mã gửi qua email. */
  code: boolean;
  google: boolean;
  microsoft: boolean;
}

export interface SyncApi {
  sync: {
    state(): Promise<SyncState>;
    /**
     * Email chưa có tài khoản thì tài khoản được tạo với mật khẩu này.
     * `confirm`: máy chủ đã gửi mã xác nhận tới email; gọi signInWithCode với mã đó.
     */
    signIn(email: string, password: string): Promise<SignInResult | 'confirm'>;
    /** Không hỏi được máy chủ thì chỉ còn mật khẩu. */
    methods(): Promise<SignInMethods>;
    /** Mở trang đăng nhập trong trình duyệt mặc định và chờ người dùng xong ở đó. */
    signInWith(provider: Provider): Promise<SignInResult>;
    cancelSignIn(): Promise<void>;
    /** Gửi mã tới email. Email chưa có tài khoản thì tài khoản được tạo khi mã đúng. */
    sendCode(email: string): Promise<void>;
    signInWithCode(email: string, code: string): Promise<SignInResult>;
    signOut(): Promise<void>;
    /** Mở hộp thoại chọn ảnh. */
    choosePhoto(): Promise<void>;
    /** Bỏ ảnh đã chọn, trở về ảnh tự lấy được. */
    resetPhoto(): Promise<void>;
    now(): Promise<void>;
    /** Địa chỉ rỗng để gỡ máy chủ. */
    setServer(url: string, key: string): Promise<void>;
  };
}
