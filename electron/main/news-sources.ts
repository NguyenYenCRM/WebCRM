/** Nguồn tin và cách xếp tin, dùng chung cho bản máy tính và bản điện thoại. Không được nạp thư viện nào của Electron. */
import type { NewsColumnId } from '../../shared/news';
import type { FeedItem } from './news-parser';

export type Source = readonly [name: string, url: string];

/** Muốn thêm, bớt nguồn tin thì sửa ở đây. Nguồn phải là RSS và dùng https. */
export const COLUMNS: readonly { id: NewsColumnId; title: string; sources: readonly Source[] }[] = [
  { id: 'church', title: 'Giáo hội', sources: [
    ['Vatican News', 'https://www.vaticannews.va/vi.rss.xml'],
    ['Giáo phận Bà Rịa', 'https://www.giaophanbaria.org/category/tin-giao-hoi-viet-nam/feed'],
    ['TGP Hà Nội', 'https://www.tonggiaophanhanoi.org/category/tin-giao-phan/feed/'],
    ['TGP Huế', 'https://tonggiaophanhue.org/category/tin-tuc/feed/'],
    ['Giáo phận Bắc Ninh', 'https://giaophanbacninh.org/feed/']
  ] },
  { id: 'vietnam', title: 'Việt Nam', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/tin-moi-nhat.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/home.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/thoi-su.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/thoi-su.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/home.rss'],
    ['VietNamNet', 'https://vietnamnet.vn/rss/thoi-su.rss']
  ] },
  { id: 'world', title: 'Quốc tế', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/the-gioi.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/thegioi-209.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/the-gioi.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/the-gioi.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/the-gioi.rss'],
    ['VietNamNet', 'https://vietnamnet.vn/rss/the-gioi.rss']
  ] },
  { id: 'health', title: 'Sức khỏe', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/suc-khoe.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/doisong/suckhoe-367.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/suc-khoe.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/suc-khoe.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/suc-khoe.rss'],
    ['VietNamNet', 'https://vietnamnet.vn/rss/suc-khoe.rss'],
    ['Sức khỏe & Đời sống', 'https://suckhoedoisong.vn/dinh-duong.rss']
  ] }
];

/** Tên các nguồn, mỗi tên một lần, để ghi trong Cài đặt. */
export const SOURCE_NAMES = [...new Set(COLUMNS.flatMap(({ sources }) => sources.map(([name]) => name)))];

const COLUMN_LIMIT = 20;
const DAY = 24 * 3_600_000;
/** Tin cũ hơn mức này không được chia chỗ, chỉ xếp sau cùng. Trang Giáo hội đăng thưa hơn báo nên được lâu hơn. */
const SHARE_FOR: Record<NewsColumnId, number> = { church: 7 * DAY, vietnam: DAY, world: DAY, health: 3 * DAY };

/** Chia thành từng lượt, mỗi lượt mỗi nguồn một tin và tin mới đứng trước, để nguồn đăng dày không chiếm hết cột. */
function mix(newestFirst: FeedItem[], oldest: number): FeedItem[] {
  const taken = new Map<string, number>();
  const rounds: FeedItem[][] = [];
  const late: FeedItem[] = [];
  for (const item of newestFirst) {
    if (item.publishedAt < oldest) {
      late.push(item);
      continue;
    }
    const round = taken.get(item.source) ?? 0;
    taken.set(item.source, round + 1);
    (rounds[round] ??= []).push(item);
  }
  return [...rounds.flat(), ...late];
}

/** VietNamNet thỉnh thoảng trả về bản cũ cả tháng; khi đó giữ tin đã có. Hai danh sách đều xếp mới nhất trước. */
export const newer = (had: FeedItem[] | undefined, got: FeedItem[]): FeedItem[] => (had?.[0] && had[0].publishedAt > (got[0]?.publishedAt ?? 0) ? had : got);

/** Trộn đều các nguồn, không trùng. Cột Việt Nam lấy tin chung nên bỏ bài đã có ở cột Quốc tế hay Sức khỏe. */
export function arrange(pools: Record<NewsColumnId, FeedItem[]>, now = Date.now()): Record<NewsColumnId, FeedItem[]> {
  const elsewhere = new Set([...pools.world, ...pools.health].map((i) => i.url));
  const pick = (id: NewsColumnId, skip?: Set<string>): FeedItem[] => {
    const seen = new Set<string>();
    // Lọc từ cũ tới mới: bài được trang khác đăng lại thì giữ bản đăng trước.
    const kept = new Set([...pools[id]].sort((a, b) => a.publishedAt - b.publishedAt).filter(({ url, title }) => {
      const key = title.toLowerCase();
      if (skip?.has(url) || seen.has(url) || seen.has(key)) return false;
      seen.add(url).add(key);
      return true;
    }));
    return mix(pools[id].filter((i) => kept.has(i)).sort((a, b) => b.publishedAt - a.publishedAt), now - SHARE_FOR[id]).slice(0, COLUMN_LIMIT);
  };
  return { church: pick('church'), vietnam: pick('vietnam', elsewhere), world: pick('world'), health: pick('health') };
}
