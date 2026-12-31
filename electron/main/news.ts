import { createHash } from 'node:crypto';
import { app, session, type Session } from 'electron';
import type { NewsColumn, NewsColumnId, NewsItem } from '../../shared/news';
import { pageImage, parseRss, type FeedItem } from './news-parser';

type Source = readonly [name: string, url: string];

/** Muốn thêm, bớt nguồn tin thì sửa ở đây. Nguồn phải là RSS và dùng https. */
const COLUMNS: readonly { id: NewsColumnId; title: string; sources: readonly Source[] }[] = [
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

const KEEP_MS = 15 * 60_000;
const RETRY_MS = 60_000;
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 4_000_000;
const MAX_IMAGE_BYTES = 5_000_000;
/** Không có SVG: loại này chứa được mã. */
const IMAGE_TYPES = /^image\/(?:jpeg|png|webp|gif|avif)$/;
const COLUMN_LIMIT = 20;
export const NEWS_PARTITION = 'webcrm-news';

/** Tin lấy được lần gần nhất của từng địa chỉ; nguồn lỗi tạm thời thì vẫn còn tin cũ để đọc. */
const lastItems = new Map<string, FeedItem[]>();
/** Hình của các tin đang hiện. Giao diện chỉ xin được hình có trong danh sách này. */
let pictures = new Map<string, { page: string; image: string | null }>();
let cache: { columns: NewsColumn[]; until: number } | null = null;
let running: Promise<NewsColumn[]> | null = null;
let newsSession: Session | null = null;

/** Session riêng, trong bộ nhớ: trang tin không nhận cookie của người dùng và không để lại gì trong hồ sơ. */
function getSession(): Session {
  if (!newsSession) {
    newsSession = session.fromPartition(NEWS_PARTITION);
    newsSession.setUserAgent(newsSession.getUserAgent().replace(new RegExp(` (?:Electron|${app.getName()})/\\S+`, 'gi'), ''));
    newsSession.setPermissionRequestHandler((_c, _p, callback) => callback(false));
  }
  return newsSession;
}

async function readLimited(response: Response, limit: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > limit) {
      void reader.cancel();
      throw new Error('Dữ liệu quá lớn');
    }
    chunks.push(value);
  }
}

const get = (url: string, cache: RequestCache): Promise<Response> =>
  getSession().fetch(url, { credentials: 'omit', cache, signal: AbortSignal.timeout(TIMEOUT_MS) });
const text = async (response: Response): Promise<string> => new TextDecoder().decode(await readLimited(response, MAX_BYTES));

async function fetchSource([name, url]: Source): Promise<boolean> {
  try {
    const response = await get(url, 'no-cache');
    if (!response.ok) return false;
    const items = parseRss(await text(response), name, Date.now());
    if (items.length === 0) return false;
    lastItems.set(url, items);
    return true;
  } catch {
    return false;
  }
}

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

function withPicture(item: FeedItem, known: typeof pictures): NewsItem {
  const id = createHash('sha256').update(item.url).digest('hex').slice(0, 32);
  known.set(id, { page: item.url, image: item.image ?? pictures.get(id)?.image ?? null });
  return { ...item, image: `/news-image/${id}` };
}

/** Tải hộ hình cho giao diện, để trang tin không biết gì về hồ sơ đang dùng. Null khi không có hình dùng được. */
export async function newsImage(id: string): Promise<Response | null> {
  const picture = pictures.get(id);
  if (!picture) return null;
  try {
    if (!picture.image) {
      const page = await get(picture.page, 'default');
      picture.image = page.ok ? pageImage(await text(page)) : null;
    }
    if (!picture.image) return null;
    const response = await get(picture.image, 'force-cache');
    const type = response.headers.get('content-type')?.split(';')[0]!.trim().toLowerCase() ?? '';
    if (!response.ok || !IMAGE_TYPES.test(type)) return null;
    return new Response(new Uint8Array(await readLimited(response, MAX_IMAGE_BYTES)), { headers: { 'Content-Type': type } });
  } catch {
    return null;
  }
}

async function refresh(): Promise<NewsColumn[]> {
  const failed = new Set<string>();
  await Promise.all(COLUMNS.flatMap(({ sources }) => sources.map(async (source) => {
    if (!(await fetchSource(source))) failed.add(source[1]);
  })));
  const pools = Object.fromEntries(COLUMNS.map(({ id, sources }) => [id, sources.flatMap(([, url]) => lastItems.get(url) ?? [])]));
  const items = arrange(pools as Record<NewsColumnId, FeedItem[]>);
  const known: typeof pictures = new Map();
  const columns = COLUMNS.map(({ id, title, sources }) => ({
    id, title, items: items[id].map((item) => withPicture(item, known)), failed: sources.filter(([, url]) => failed.has(url)).map(([name]) => name)
  }));
  pictures = known;
  cache = { columns, until: Date.now() + (failed.size > 0 ? RETRY_MS : KEEP_MS) };
  return columns;
}

/** Mọi cửa sổ và hồ sơ dùng chung kết quả; nhiều nơi hỏi cùng lúc thì chỉ gọi mạng một lần. */
export function listNews(fresh: boolean): Promise<NewsColumn[]> {
  if (!fresh && cache && Date.now() < cache.until) return Promise.resolve(cache.columns);
  running ??= refresh().finally(() => { running = null; });
  return running;
}
