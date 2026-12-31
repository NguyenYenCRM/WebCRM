/** Nguồn tin và cách xếp tin, dùng chung cho bản máy tính và bản điện thoại. Không được nạp thư viện nào của Electron. */
import type { NewsColumnId } from '../../shared/news';
import type { FeedItem } from './news-parser';

export type Source = readonly [name: string, url: string];

/** Muốn thêm, bớt nguồn tin thì sửa ở đây. Nguồn phải là RSS và dùng https. */
export const COLUMNS: readonly { id: NewsColumnId; title: string; sources: readonly Source[] }[] = [
  { id: 'church', title: 'Giáo hội', sources: [
    ['Vatican News', 'https://www.vaticannews.va/vi.rss.xml'],
    ['Giáo phận Bà Rịa', 'https://www.giaophanbaria.org/category/tin-giao-hoi-viet-nam/feed']
  ] },
  { id: 'vietnam', title: 'Việt Nam', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/tin-moi-nhat.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/home.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/thoi-su.rss']
  ] },
  { id: 'world', title: 'Quốc tế', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/the-gioi.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/thegioi-209.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/the-gioi.rss']
  ] },
  { id: 'health', title: 'Sức khỏe', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/suc-khoe.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/doisong/suckhoe-367.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/suc-khoe.rss']
  ] }
];

const COLUMN_LIMIT = 20;

/** Mới nhất trước, không trùng. Cột Việt Nam lấy tin chung nên bỏ bài đã có ở cột Quốc tế hay Sức khỏe. */
export function arrange(pools: Record<NewsColumnId, FeedItem[]>): Record<NewsColumnId, FeedItem[]> {
  const elsewhere = new Set([...pools.world, ...pools.health].map((i) => i.url));
  const pick = (items: FeedItem[], skip?: Set<string>): FeedItem[] => {
    const seen = new Set<string>();
    return [...items].sort((a, b) => b.publishedAt - a.publishedAt).filter(({ url, title }) => {
      const key = title.toLowerCase();
      if (skip?.has(url) || seen.has(url) || seen.has(key)) return false;
      seen.add(url).add(key);
      return true;
    }).slice(0, COLUMN_LIMIT);
  };
  return { church: pick(pools.church), vietnam: pick(pools.vietnam, elsewhere), world: pick(pools.world), health: pick(pools.health) };
}
