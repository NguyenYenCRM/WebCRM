import { arrange, COLUMNS, newer, retrySoon } from '../../../electron/main/news-sources';
import { pageImage, parseRss, type FeedItem } from '../../../electron/main/news-parser';
import type { NewsColumnId } from '../../../shared/news';
import { native } from './native';

export interface MobileColumn { id: NewsColumnId; title: string; items: FeedItem[]; failed: string[] }

const KEEP_MS = 15 * 60_000;
const RETRY_MS = 60_000;
const SOURCE_MS = 20_000;
const MAX_CHARS = 4_000_000;

/** Tin lấy được lần gần nhất của từng địa chỉ; nguồn lỗi tạm thời thì vẫn còn tin cũ để đọc. */
const lastItems = new Map<string, FeedItem[]>();
let cache: { columns: MobileColumn[]; until: number } | null = null;
let running: Promise<MobileColumn[]> | null = null;

async function fetchSource(name: string, url: string): Promise<boolean> {
  try {
    const answer = await Promise.race([
      native('fetchText', { url, limit: MAX_CHARS }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Nguồn tin trả lời quá lâu')), SOURCE_MS))
    ]);
    const items = answer.ok ? parseRss(answer.text, name, Date.now()) : [];
    if (items.length === 0) return false;
    lastItems.set(url, newer(lastItems.get(url), items));
    return true;
  } catch {
    return false;
  }
}

function build(failed: Set<string>): MobileColumn[] {
  const pools = Object.fromEntries(COLUMNS.map(({ id, sources }) => [id, sources.flatMap(([, url]) => lastItems.get(url) ?? [])]));
  const items = arrange(pools as Record<NewsColumnId, FeedItem[]>);
  return COLUMNS.map(({ id, title, sources }) => ({ id, title, items: items[id], failed: [...new Set(sources.filter(([, url]) => failed.has(url)).map(([name]) => name))] }));
}

async function refresh(onPart: (columns: MobileColumn[]) => void): Promise<MobileColumn[]> {
  const failed = new Set<string>();
  const first = lastItems.size === 0;
  await Promise.all(COLUMNS.flatMap(({ sources }) => sources.map(async ([name, url]) => {
    if (!(await fetchSource(name, url))) failed.add(url);
    // Lần đầu thì nguồn nào về trước hiện trước, không bắt người đọc chờ nguồn chậm nhất.
    else if (first) onPart(build(failed));
  })));
  const columns = build(failed);
  cache = { columns, until: Date.now() + (retrySoon(failed.size) ? RETRY_MS : KEEP_MS) };
  return columns;
}

export const cachedNews = (): MobileColumn[] | null => cache?.columns ?? null;

export function listNews(fresh: boolean, onPart: (columns: MobileColumn[]) => void): Promise<MobileColumn[]> {
  if (!fresh && cache && Date.now() < cache.until) return Promise.resolve(cache.columns);
  running ??= refresh(onPart).finally(() => { running = null; });
  return running;
}

/** RSS không kèm hình thì lấy hình đại diện của trang bài viết. */
const pageImages = new Map<string, Promise<string | null>>();
export function findImage(url: string): Promise<string | null> {
  let found = pageImages.get(url);
  if (!found) {
    found = native('fetchText', { url, limit: 1_000_000 }).then((r) => (r.ok ? pageImage(r.text) : null)).catch(() => null);
    pageImages.set(url, found);
  }
  return found;
}
