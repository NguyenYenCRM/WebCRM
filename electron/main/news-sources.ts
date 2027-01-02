/** Nguồn tin và cách xếp tin, dùng chung cho bản máy tính và bản điện thoại. Không được nạp thư viện nào của Electron. */
import { isVideoPage, type NewsColumnId } from '../../shared/news';
import type { FeedItem } from './news-parser';

export type Source = readonly [name: string, url: string];

/** Video mới của một kênh YouTube chính thức. */
const channel = (id: string): string => `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`;

/** Muốn thêm, bớt nguồn tin thì sửa ở đây. Nguồn phải là RSS hoặc kênh YouTube, và dùng https. */
export const COLUMNS: readonly { id: NewsColumnId; title: string; sources: readonly Source[] }[] = [
  { id: 'church', title: 'Giáo hội', sources: [
    ['Vatican News', 'https://www.vaticannews.va/vi.rss.xml'],
    ['Giáo phận Bà Rịa', 'https://www.giaophanbaria.org/category/tin-giao-hoi-viet-nam/feed'],
    ['TGP Hà Nội', 'https://www.tonggiaophanhanoi.org/category/tin-giao-phan/feed/'],
    ['TGP Huế', 'https://tonggiaophanhue.org/category/tin-tuc/feed/'],
    ['Giáo phận Bắc Ninh', 'https://giaophanbacninh.org/feed/'],
    ['Vatican News', channel('UC1HuzI97H8M5bI3Wl6wKdvA')],
    ['TGP Huế', channel('UCYBBvTPLs2osH6qyEhDbMFQ')],
    ['Giáo phận Bắc Ninh', channel('UCUptnRy9DiV5brpsyJQFORg')]
  ] },
  { id: 'vietnam', title: 'Việt Nam', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/tin-moi-nhat.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/home.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/thoi-su.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/thoi-su.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/home.rss'],
    ['VietNamNet', 'https://vietnamnet.vn/rss/thoi-su.rss'],
    // RSS này chỉ có mục Trong nước nên không đặt ở cột Quốc tế.
    ['RFA Tiếng Việt', 'https://www.rfa.org/arc/outboundfeeds/vietnamese/rss/'],
    ['Tuổi Trẻ', channel('UC47WI-kZXFf0H_f7pvaNCEQ')],
    ['Thanh Niên', channel('UCIW9cGgoRuGJnky3K3tbzNg')],
    ['VnExpress', channel('UCpK5nl5llhUL4QKq03qan8g')],
    ['Dân trí', channel('UCHZ_b_qC_k_ORdCkiPCpFsw')]
  ] },
  { id: 'world', title: 'Quốc tế', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/the-gioi.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/thegioi-209.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/the-gioi.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/the-gioi.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/the-gioi.rss'],
    ['VietNamNet', 'https://vietnamnet.vn/rss/the-gioi.rss'],
    ['BBC Tiếng Việt', 'https://feeds.bbci.co.uk/vietnamese/rss.xml'],
    ['RFI Tiếng Việt', 'https://www.rfi.fr/vi/rss'],
    // Các nguồn dưới đây bằng tiếng Anh. AP không mở RSS trên trang của họ, nên lấy từ tài khoản chính thức của AP ở Flipboard; liên kết vẫn mở apnews.com.
    ['DW', 'https://rss.dw.com/xml/rss-en-world'],
    ['NPR', 'https://feeds.npr.org/1004/rss.xml'],
    ['AP', 'https://flipboard.com/@AssociatedPress.rss'],
    ['Snopes', 'https://www.snopes.com/feed/'],
    // Reuters và AFP không có RSS tin tức công khai nên chỉ có video.
    ['Reuters', channel('UChqUTb7kYRX8-EiaN3XFrSQ')],
    ['AFP', channel('UC86dbj-lbDks_hZ5gRKL49Q')],
    ['AP', channel('UC52X5wxOL_s5yw0dQk7NtgA')],
    ['DW', channel('UCknLrEdhRCp1aegoMqRaCZg')],
    ['BBC Tiếng Việt', channel('UCpoNfKwZbecrcFpzm0ET4uw')]
  ] },
  { id: 'health', title: 'Sức khỏe', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/suc-khoe.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/doisong/suckhoe-367.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/suc-khoe.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/suc-khoe.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/suc-khoe.rss'],
    ['VietNamNet', 'https://vietnamnet.vn/rss/suc-khoe.rss'],
    ['Sức khỏe & Đời sống', 'https://suckhoedoisong.vn/dinh-duong.rss'],
    ['VTV Sống khỏe', channel('UCv82-2M9nEeZDOaYIDdlzPQ')]
  ] },
  { id: 'economy', title: 'Kinh tế', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/kinh-doanh.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/kinhte-311.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/kinh-doanh.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/kinh-te.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/kinh-doanh.rss'],
    ['VietNamNet', 'https://vietnamnet.vn/rss/kinh-doanh.rss']
  ] },
  // RSS công nghệ của VietnamPlus lẫn tin chiến sự, của VietNamNet đã ngừng cập nhật, nên không dùng.
  { id: 'tech', title: 'Công nghệ', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/cong-nghe.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/khoa-hoc-cong-nghe.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/cong-nghe.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/cong-nghe.rss']
  ] },
  { id: 'education', title: 'Giáo dục', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/giao-duc.rss'],
    ['VietnamPlus', 'https://www.vietnamplus.vn/rss/xahoi/giaoduc-316.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/giao-duc.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/giao-duc.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/giao-duc.rss'],
    ['VietNamNet', 'https://vietnamnet.vn/rss/giao-duc.rss']
  ] },
  { id: 'sport', title: 'Thể thao', sources: [
    ['Tuổi Trẻ', 'https://tuoitre.vn/rss/the-thao.rss'],
    ['VnExpress', 'https://vnexpress.net/rss/the-thao.rss'],
    ['Thanh Niên', 'https://thanhnien.vn/rss/the-thao.rss'],
    ['Dân trí', 'https://dantri.com.vn/rss/the-thao.rss'],
    ['VietNamNet', 'https://vietnamnet.vn/rss/the-thao.rss']
  ] }
];

/** Tên các nguồn, mỗi tên một lần, để ghi trong Cài đặt. */
export const SOURCE_NAMES = [...new Set(COLUMNS.flatMap(({ sources }) => sources.map(([name]) => name)))];

/** Hãng tin quốc tế đăng thưa hơn báo trong nước, nên được xếp xen kẽ để luôn có mặt ở đầu cột. */
const WORLD_PRESS = new Set(['BBC Tiếng Việt', 'RFI Tiếng Việt', 'DW', 'NPR', 'AP', 'Snopes']);

const COLUMN_LIMIT = 20;
const DAY = 24 * 3_600_000;
/** Tin cũ hơn mức này không được chia chỗ, chỉ xếp sau cùng. Trang Giáo hội đăng thưa hơn báo nên được lâu hơn. */
const SHARE_FOR: Record<NewsColumnId, number> = { church: 7 * DAY, vietnam: 2 * DAY, world: 2 * DAY, health: 3 * DAY, economy: 3 * DAY, tech: 3 * DAY, education: 3 * DAY, sport: 3 * DAY };

/** Video cũ hơn mức này thì thôi không hiện. VTV Sống khỏe vài ngày mới có một video. */
const VIDEO_FOR: Partial<Record<NewsColumnId, number>> = { church: 7 * DAY, vietnam: 2 * DAY, world: 2 * DAY, health: 14 * DAY };
/** Cứ bốn chỗ có một video, bắt đầu từ chỗ hình lớn đầu cột. */
const VIDEO_EVERY = 4;

function withVideos(articles: FeedItem[], videos: FeedItem[]): FeedItem[] {
  const all: FeedItem[] = [];
  let v = 0;
  for (const article of articles) {
    if (all.length % VIDEO_EVERY === 0 && v < videos.length) all.push(videos[v++]!);
    all.push(article);
  }
  return [...all, ...videos.slice(v)];
}

/** Xen kẽ báo trong nước với hãng tin quốc tế; cột chỉ có một loại thì giữ nguyên thứ tự. */
function alternate(round: FeedItem[]): FeedItem[] {
  const isPress = (i: FeedItem): boolean => WORLD_PRESS.has(i.source);
  const lead = round.filter((i) => isPress(i) === isPress(round[0]!));
  const other = round.filter((i) => isPress(i) !== isPress(round[0]!));
  return Array.from({ length: Math.max(lead.length, other.length) }, (_, i) => [lead[i], other[i]]).flat().filter((i) => i !== undefined);
}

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
  return [...rounds.flatMap(alternate), ...late];
}

/** Trang tab mới hỏi tin theo nhịp này. */
export const TICK_MS = 2 * 60_000;
/** Mỗi nhịp, một trang chỉ bị hỏi tối đa chừng này địa chỉ: Tuổi Trẻ có 7, YouTube có 13. VnExpress trả lỗi 503 khi bị hỏi dồn. */
const PER_HOST = 2;
/** Hẹn giờ của hai bên lệch nhau vài giây; không có mức này thì cứ hai nhịp lại hụt một. */
const SLACK_MS = 10_000;

export interface Plan { due: number; failures: number }

/** Bao lâu nữa hỏi lại một nguồn. Nguồn vừa có bài thì hỏi lại ở nhịp sau, nguồn đăng thưa thì lâu hơn, tối đa 15 phút; nguồn lỗi thì giãn dần tới 30 phút. */
export function waitFor(newest: number, failures: number, now: number): number {
  if (failures > 0) return Math.min(TICK_MS * 2 ** failures, 30 * 60_000);
  return Math.min(Math.max((now - newest) / 10, TICK_MS), 15 * 60_000);
}

/** Các nguồn tới lượt: nguồn chờ lâu nhất trước, không quá `PER_HOST` địa chỉ của một trang. Nguồn chưa hỏi lần nào thì hỏi ngay. */
export function dueSources(plans: ReadonlyMap<string, Plan>, now: number): Source[] {
  const perHost = new Map<string, number>();
  return COLUMNS.flatMap(({ sources }) => sources)
    .filter(([, url]) => (plans.get(url)?.due ?? 0) <= now + SLACK_MS)
    .sort(([, a], [, b]) => (plans.get(a)?.due ?? 0) - (plans.get(b)?.due ?? 0))
    .filter(([, url]) => {
      if (!plans.has(url)) return true;
      const { host } = new URL(url);
      perHost.set(host, (perHost.get(host) ?? 0) + 1);
      return perHost.get(host)! <= PER_HOST;
    });
}

/** VietNamNet thỉnh thoảng trả về bản cũ cả tháng; khi đó giữ tin đã có. Hai danh sách đều xếp mới nhất trước. */
export const newer = (had: FeedItem[] | undefined, got: FeedItem[]): FeedItem[] => (had?.[0] && had[0].publishedAt > (got[0]?.publishedAt ?? 0) ? had : got);

/** Trộn đều các nguồn, không trùng. Cột Việt Nam lấy tin chung nên bỏ bài đã có ở các cột theo chủ đề; bài nằm ở hai chủ đề thì cột xếp trước giữ. */
export function arrange(given: Partial<Record<NewsColumnId, FeedItem[]>>, now = Date.now()): Record<NewsColumnId, FeedItem[]> {
  const pools = Object.fromEntries(COLUMNS.map(({ id }) => [id, given[id] ?? []])) as Record<NewsColumnId, FeedItem[]>;
  const urls = (...ids: NewsColumnId[]): Set<string> => new Set(ids.flatMap((id) => pools[id]).map((i) => i.url));
  const pick = (id: NewsColumnId, skip?: Set<string>): FeedItem[] => {
    const seen = new Set<string>();
    // Lọc từ cũ tới mới: bài được trang khác đăng lại thì giữ bản đăng trước.
    const kept = new Set([...pools[id]].sort((a, b) => a.publishedAt - b.publishedAt).filter(({ url, title, video }) => {
      const key = title.toLowerCase();
      if (skip?.has(url) || seen.has(url) || seen.has(key) || (video && seen.has(`video ${video}`))) return false;
      seen.add(url).add(key);
      if (video) seen.add(`video ${video}`);
      return true;
    }));
    const sorted = pools[id].filter((i) => kept.has(i)).sort((a, b) => b.publishedAt - a.publishedAt);
    const videos = sorted.filter((i) => isVideoPage(i.url) && i.publishedAt >= now - (VIDEO_FOR[id] ?? 2 * DAY));
    const articles = mix(sorted.filter((i) => !isVideoPage(i.url)), now - SHARE_FOR[id]);
    return withVideos(articles, mix(videos, 0)).slice(0, COLUMN_LIMIT);
  };
  return {
    church: pick('church'), vietnam: pick('vietnam', urls('world', 'health', 'economy', 'tech', 'education', 'sport')), world: pick('world'), health: pick('health'),
    economy: pick('economy', urls('world', 'health')), tech: pick('tech', urls('world', 'health', 'economy')),
    education: pick('education', urls('world', 'health', 'economy', 'tech')), sport: pick('sport', urls('world', 'health', 'economy', 'tech', 'education'))
  };
}
