/** Cập nhật ứng dụng qua GitHub Releases. Preload nạp file này nên nó không được kéo theo thư viện nào. */
export const UPDATE_CHANNELS = { check: 'webcrm:update-check', download: 'webcrm:update-download', open: 'webcrm:update-open' } as const;

/**
 * Cách đưa bản mới vào máy. `self`: tự cài khi đóng ứng dụng. `password`: Ubuntu, cần mật khẩu của máy.
 * `manual`: không ghi được vào nơi đặt ứng dụng, người dùng tự cài file đã tải.
 */
export type UpdateWay = 'self' | 'password' | 'manual';

export interface UpdateState {
  /** `off`: bản này chưa gắn với kho GitHub nào. */
  status: 'off' | 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'error';
  /** Bản mới tìm thấy, ví dụ "0.9.0". */
  version: string | null;
  notes: string;
  /** Phần đã tải, từ 0 đến 1. */
  progress: number;
  /** Khi `ready`. */
  way: UpdateWay | null;
  /** Cách `manual`: tên file đã đưa ra thư mục Tải xuống. */
  file: string | null;
  error: string | null;
}

export interface UpdateApi {
  updates: {
    check(): Promise<void>;
    download(): Promise<void>;
    /** Dùng bản đã tải xong: mở lại để cài, hỏi mật khẩu rồi cài, hoặc mở thư mục chứa file, tùy `way`. */
    open(): Promise<void>;
  };
}
