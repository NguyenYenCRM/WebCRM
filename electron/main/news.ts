import { createHash } from 'node:crypto';
import { app, session, type Session } from 'electron';
import type { NewsColumn, NewsColumnId, NewsItem } from '../../shared/news';
import { pageImage, parseRss, type FeedItem } from './news-parser';
import { arrange, COLUMNS, newer, retrySoon, type Source } from './news-sources';
import { readLimited } from './read-limited';

const KEEP_MS = 15 * 60_000;
const RETRY_MS = 60_000;
const TIMEOUT_MS = 8_000;
/** Sau mức này, cột nào cũng có tin thì hiện luôn, không chờ trang chậm hay bị chặn. */
const ENOUGH_MS = 3_000;
const MAX_BYTES = 4_000_000;
const MAX_IMAGE_BYTES = 5_000_000;
/** Không có SVG: loại này chứa được mã. */
const IMAGE_TYPES = /^image\/(?:jpeg|png|webp|gif|avif)$/;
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

const get = (url: string, cache: RequestCache): Promise<Response> =>
  getSession().fetch(url, { credentials: 'omit', cache, signal: AbortSignal.timeout(TIMEOUT_MS) });
const text = async (response: Response): Promise<string> => new TextDecoder().decode(await readLimited(response, MAX_BYTES));

async function fetchSource([name, url]: Source): Promise<boolean> {
  try {
    const response = await get(url, 'no-cache');
    if (!response.ok) return false;
    const items = parseRss(await text(response), name, Date.now());
    if (items.length === 0) return false;
    lastItems.set(url, newer(lastItems.get(url), items));
    return true;
  } catch {
    return false;
  }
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

function build(failed: Set<string>, known: typeof pictures): NewsColumn[] {
  const pools = Object.fromEntries(COLUMNS.map(({ id, sources }) => [id, sources.flatMap(([, url]) => lastItems.get(url) ?? [])]));
  const items = arrange(pools as Record<NewsColumnId, FeedItem[]>);
  const columns = COLUMNS.map(({ id, title, sources }) => ({
    id, title, items: items[id].map((item) => withPicture(item, known)), failed: [...new Set(sources.filter(([, url]) => failed.has(url)).map(([name]) => name))]
  }));
  pictures = known;
  cache = { columns, until: Date.now() + (retrySoon(failed.size) ? RETRY_MS : KEEP_MS) };
  return columns;
}

async function refresh(): Promise<NewsColumn[]> {
  const failed = new Set<string>();
  const started = Date.now();
  let show = (): void => undefined;
  const enough = new Promise<void>((resolve) => { show = resolve; });
  const check = (): void => {
    if (Date.now() - started >= ENOUGH_MS && COLUMNS.every(({ sources }) => sources.some(([, url]) => lastItems.has(url)))) show();
  };
  const timer = setTimeout(check, ENOUGH_MS + 20);
  let done = false;
  const all = Promise.all(COLUMNS.flatMap(({ sources }) => sources.map(async (source) => {
    if (!(await fetchSource(source))) failed.add(source[1]);
    check();
  }))).then(() => { done = true; clearTimeout(timer); });
  await Promise.race([all, enough]);
  const columns = build(failed, new Map());
  // Nguồn chậm về sau thì có mặt ở lần mở tab kế tiếp; giữ hình của các tin đang hiện.
  if (!done) void all.then(() => build(failed, new Map(pictures)));
  return columns;
}

/** Mọi cửa sổ và hồ sơ dùng chung kết quả; nhiều nơi hỏi cùng lúc thì chỉ gọi mạng một lần. */
export function listNews(fresh: boolean): Promise<NewsColumn[]> {
  if (!fresh && cache && Date.now() < cache.until) return Promise.resolve(cache.columns);
  running ??= refresh().finally(() => { running = null; });
  return running;
}
