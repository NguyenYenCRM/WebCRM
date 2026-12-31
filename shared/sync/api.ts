/** Kênh IPC và API của việc đồng bộ. Preload nạp file này nên nó không được kéo theo thư viện nào. */
export const SYNC_CHANNELS = {
  state: 'webcrm:sync-state', signIn: 'webcrm:sync-sign-in', signUp: 'webcrm:sync-sign-up',
  signOut: 'webcrm:sync-sign-out', now: 'webcrm:sync-now', setServer: 'webcrm:sync-set-server'
} as const;

export interface SyncState {
  /** null: chưa có máy chủ nào. `builtin`: đi kèm bản cài, người dùng không sửa được. */
  server: { url: string; builtin: boolean } | null;
  /** Email đang đăng nhập, hoặc null. */
  email: string | null;
  /** `expired`: phải đăng nhập lại. `waiting`: lần gần nhất không xong, sẽ tự thử lại. */
  status: 'signed-out' | 'expired' | 'syncing' | 'synced' | 'waiting';
  lastSyncedAt: number | null;
  error: string | null;
}

/** `elsewhere`: tài khoản được mở trong cửa sổ của hồ sơ riêng, hồ sơ này giữ nguyên. */
export type SignInResult = 'signed-in' | 'elsewhere';

export interface SyncApi {
  sync: {
    state(): Promise<SyncState>;
    signIn(email: string, password: string): Promise<SignInResult>;
    /** `confirm`: phải bấm liên kết trong thư rồi mới đăng nhập được. */
    signUp(email: string, password: string): Promise<SignInResult | 'confirm'>;
    signOut(): Promise<void>;
    now(): Promise<void>;
    /** Địa chỉ rỗng để gỡ máy chủ. */
    setServer(url: string, key: string): Promise<void>;
  };
}
