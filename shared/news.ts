/** Tin RSS ở trang tab mới. Preload nạp file này nên nó không được kéo theo thư viện nào. */
export const NEWS_CHANNELS = { list: 'webcrm:news-list' } as const;

export type NewsColumnId = 'church' | 'vietnam' | 'world' | 'health';

export interface NewsItem {
  title: string;
  url: string;
  source: string;
  /** Mốc thời gian, tính bằng mili giây. */
  publishedAt: number;
  /** Địa chỉ hình trong giao diện, do main tải hộ. */
  image: string;
}

export interface NewsColumn {
  id: NewsColumnId;
  title: string;
  items: NewsItem[];
  /** Tên các nguồn không lấy được tin ở lần gọi gần nhất. */
  failed: string[];
}

export interface NewsApi {
  news: {
    /** `fresh` để lấy lại ngay, không dùng tin đã giữ sẵn. */
    list(fresh: boolean): Promise<NewsColumn[]>;
  };
}
