/** Chặn quảng cáo có sẵn: phần dùng chung giữa main, preload và giao diện. */

export const ADBLOCK_CHANNELS = {
  count: 'webcrm:adblock-count',
  setSite: 'webcrm:adblock-site',
  info: 'webcrm:adblock-info'
} as const;

export interface AdBlockInfo {
  /** Ngày giờ (UTC) của bộ lọc đang dùng; null khi không đọc được bộ lọc nào. */
  version: string | null;
  problem: string | null;
}

export interface AdBlockApi {
  adblock: {
    /** Số yêu cầu đã chặn trên trang đang mở; null khi không đếm được. */
    count(): Promise<number | null>;
    /** Bật hoặc tắt cho website đang mở rồi tải lại trang. */
    setSite(on: boolean): Promise<void>;
    info(): Promise<AdBlockInfo>;
  };
}
