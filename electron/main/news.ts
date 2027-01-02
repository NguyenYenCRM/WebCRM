import { createHash } from 'node:crypto';
import { app, session, type Session } from 'electron';
import type { NewsColumn, NewsItem } from '../../shared/news';
import { pageImage, parseRss, type FeedItem } from './news-parser';
import { arrange, COLUMNS, dueSources, newer, TICK_MS, waitFor, type Plan, type Source } from './news-sources';
import { readLimited } from './read-limited';

/** Giữ hình của tin đã rời danh sách thêm một lúc, vì cửa sổ khác có thể còn đang hiện tin đó. */
const PICTURE_MS = 30 * 60_000;
/** Một trang nhận cùng lúc không quá chừng này yêu cầu. */
const AT_ONCE = 3;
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
/** Lần hỏi kế tiếp của từng địa chỉ và số lần lỗi liên tiếp. */
const plans = new Map<string, Plan>();
/** Hình của các tin đang hiện. Giao diện chỉ xin được hình có trong danh sách này. */
const pictures = new Map<string, { page: string; image: string | null; seen: number }>();
let cache: { columns: NewsColumn[]; until: number } | null = null;
let running: { fresh: boolean; result: Promise<NewsColumn[]> } | null = null;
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

function withPicture(item: FeedItem): NewsItem {
  const id = createHash('sha256').update(item.url).digest('hex').slice(0, 32);
  pictures.set(id, { page: item.url, image: item.image ?? pictures.get(id)?.image ?? null, seen: Date.now() });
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

function build(): NewsColumn[] {
  const items = arrange(Object.fromEntries(COLUMNS.map(({ id, sources }) => [id, sources.flatMap(([, url]) => lastItems.get(url) ?? [])])));
  const columns = COLUMNS.map(({ id, title, sources }) => ({
    id, title, items: items[id].map(withPicture), failed: [...new Set(sources.filter(([, url]) => plans.get(url)?.failures).map(([name]) => name))]
  }));
  for (const [id, { seen }] of pictures) if (seen < Date.now() - PICTURE_MS) pictures.delete(id);
  cache = { columns, until: Date.now() + TICK_MS - 10_000 };
  return columns;
}

/** Hỏi các nguồn, mỗi trang vài địa chỉ một lúc. */
async function fetchAll(sources: Source[], onEach: () => void): Promise<void> {
  const hosts = new Map<string, Source[]>();
  for (const source of sources) {
    const { host } = new URL(source[1]);
    hosts.set(host, [...(hosts.get(host) ?? []), source]);
  }
  let worked = false;
  const lane = async (queue: Source[]): Promise<void> => {
    for (let source = queue.shift(); source; source = queue.shift()) {
      const [, url] = source;
      const ok = await fetchSource(source);
      worked ||= ok;
      const failures = ok ? 0 : (plans.get(url)?.failures ?? 0) + 1;
      plans.set(url, { failures, due: Date.now() + waitFor(lastItems.get(url)?.[0]?.publishedAt ?? 0, failures, Date.now()) });
      onEach();
    }
  };
  await Promise.all([...hosts.values()].flatMap((queue) => Array.from({ length: AT_ONCE }, () => lane(queue))));
  // Không trang nào trả lời là do mất mạng, không phải lỗi của từng trang: lần sau hỏi lại hết.
  if (!worked && hosts.size >= 3) for (const [, url] of sources) plans.set(url, { failures: 1, due: 0 });
}

async function refresh(fresh: boolean): Promise<NewsColumn[]> {
  const sources = fresh ? COLUMNS.flatMap((c) => c.sources) : dueSources(plans, Date.now());
  const started = Date.now();
  let show = (): void => undefined;
  const enough = new Promise<void>((resolve) => { show = resolve; });
  const check = (): void => {
    if (Date.now() - started >= ENOUGH_MS && COLUMNS.every((c) => c.sources.some(([, url]) => lastItems.has(url)))) show();
  };
  const timer = setTimeout(check, ENOUGH_MS + 20);
  let done = false;
  const all = fetchAll(sources, check).then(() => { done = true; clearTimeout(timer); });
  await Promise.race([all, enough]);
  // Nguồn chậm về sau thì có mặt ở lần hỏi kế tiếp.
  if (!done) void all.then(build);
  return build();
}

export const keptNews = (): NewsColumn[] | null => cache?.columns ?? null;

/** Mọi cửa sổ và hồ sơ dùng chung kết quả; nhiều nơi hỏi cùng lúc thì chỉ gọi mạng một lần. */
export function listNews(fresh: boolean): Promise<NewsColumn[]> {
  if (!fresh && cache && Date.now() < cache.until) return Promise.resolve(cache.columns);
  if (running) return fresh && !running.fresh ? running.result.then(() => listNews(true)) : running.result;
  const result = refresh(fresh).finally(() => { running = null; });
  running = { fresh, result };
  return result;
}
