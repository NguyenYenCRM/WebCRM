/** Kiểu dữ liệu và API của phần tải video. */

export interface MediaOption {
  id: string;
  kind: 'video' | 'audio';
  /** "1080p", "MP3 192 kbps"… */
  label: string;
  /** "MP4", "WEBM"… */
  detail: string;
  /** 0 khi chưa biết. */
  bytes: number;
  /** Dung lượng chỉ là ước tính. */
  approximate: boolean;
}

export interface MediaItem {
  id: string;
  title: string;
  /** Độ dài tính bằng giây, null khi chưa biết. */
  seconds: number | null;
  /** Ảnh xem trước dạng data:, hoặc null. */
  image: string | null;
  options: MediaOption[];
}

export interface MediaList {
  items: MediaItem[];
  /** Danh sách đã đầy đủ, không cần hỏi thêm bộ công cụ. */
  complete: boolean;
  /** Câu giải thích khi không tải được, hoặc null. */
  problem: string | null;
}

export interface MediaToolsState {
  /** unsupported: hệ máy này không có bộ công cụ. */
  status: 'missing' | 'installing' | 'ready' | 'unsupported';
  /** 0..1 khi đang cài. */
  progress: number;
  /** Dung lượng phải tải để cài. */
  bytes: number;
  error: string | null;
}

export interface MediaState {
  /** Trang của tab đang mở có video hoặc âm thanh. */
  found: boolean;
  tools: MediaToolsState;
}

export const NO_MEDIA: MediaState = { found: false, tools: { status: 'missing', progress: 0, bytes: 0, error: null } };

export const MEDIA_CHANNELS = {
  list: 'webcrm:media-list',
  analyze: 'webcrm:media-analyze',
  install: 'webcrm:media-install',
  download: 'webcrm:media-download'
} as const;

export interface MediaApi {
  media: {
    /** Các file nhận ra ngay từ trang, không cần công cụ. */
    list(): Promise<MediaList>;
    /** Hỏi bộ công cụ để biết mọi độ phân giải; có thể mất vài giây. */
    analyze(): Promise<MediaList>;
    install(): Promise<void>;
    /** `optionId` lấy từ danh sách gần nhất của trang đang mở. Bộ công cụ chưa cài xong thì chờ rồi mới tải. */
    download(optionId: string): Promise<void>;
  };
}
