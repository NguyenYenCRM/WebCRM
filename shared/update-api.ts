/** Cập nhật ứng dụng qua GitHub Releases. Preload nạp file này nên nó không được kéo theo thư viện nào. */
export const UPDATE_CHANNELS = { check: 'webcrm:update-check', download: 'webcrm:update-download', open: 'webcrm:update-open' } as const;

export interface UpdateState {
  /** `off`: bản này chưa gắn với kho GitHub nào. */
  status: 'off' | 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'error';
  /** Bản mới tìm thấy, ví dụ "0.9.0". */
  version: string | null;
  notes: string;
  /** Phần đã tải, từ 0 đến 1. */
  progress: number;
  /** Tên file đã tải xong trong thư mục Tải xuống. */
  file: string | null;
  error: string | null;
}

export interface UpdateApi {
  updates: {
    check(): Promise<void>;
    download(): Promise<void>;
    /** Windows: chạy bộ cài rồi thoát. Mac và Ubuntu: mở thư mục chứa file. */
    open(): Promise<void>;
  };
}
