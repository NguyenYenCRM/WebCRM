/** Tin RSS ở trang tab mới. Preload nạp file này nên nó không được kéo theo thư viện nào. */
export const NEWS_CHANNELS = { list: 'webcrm:news-list', kept: 'webcrm:news-kept' } as const;

export type NewsColumnId = 'church' | 'vietnam' | 'world' | 'health' | 'economy' | 'tech' | 'education' | 'sport';

export interface NewsItem {
  title: string;
  url: string;
  source: string;
  /** Mốc thời gian, tính bằng mili giây. */
  publishedAt: number;
  /** Địa chỉ hình trong giao diện, do main tải hộ. */
  image: string;
  /** Mã video YouTube xem được ngay trong cột tin; null khi tin không có video. */
  video: string | null;
}

/** Trình phát nhúng của YouTube, loại không đặt cookie khi chưa bấm phát. */
export const VIDEO_PLAYER = 'https://www.youtube-nocookie.com/embed/';

export const isVideoPage = (url: string): boolean => url.startsWith('https://www.youtube.com/watch?');

export interface NewsColumn {
  id: NewsColumnId;
  title: string;
  items: NewsItem[];
  /** Tên các nguồn không lấy được tin ở lần gọi gần nhất. */
  failed: string[];
}

export interface NewsApi {
  news: {
    /** Tin đang giữ sẵn, trả lời ngay mà không gọi mạng; null khi chưa lấy lần nào. */
    kept(): Promise<NewsColumn[] | null>;
    /** Hỏi các nguồn đã tới lượt. `fresh` để hỏi lại mọi nguồn ngay. */
    list(fresh: boolean): Promise<NewsColumn[]>;
  };
}
