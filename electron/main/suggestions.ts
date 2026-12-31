import type { Session } from 'electron';
import { buildSearchUrl, resolveInput } from '../../shared/address';
import type { Suggestion } from '../../shared/types';
import type { ProfileContext } from './data-port';

const LOCAL_LIMIT = 4;
const REMOTE_LIMIT = 6;
const REMOTE_TIMEOUT_MS = 4000;

/** Đọc phản hồi OpenSearch: ["từ khóa", ["gợi ý 1", ...]]. */
export function parseOpenSearch(body: unknown): string[] {
  if (!Array.isArray(body) || !Array.isArray(body[1])) return [];
  return body[1].filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 200).slice(0, REMOTE_LIMIT);
}

async function remoteSuggestions(session: Session, template: string, query: string): Promise<string[]> {
  try {
    const response = await session.fetch(buildSearchUrl(template, query), {
      credentials: 'omit',
      signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS)
    });
    return response.ok ? parseOpenSearch(await response.json()) : [];
  } catch {
    return [];
  }
}

/** `online` = false: chỉ lấy dữ liệu trên máy, trả lời ngay để giao diện không phải chờ mạng. */
export async function suggest(input: string, profile: ProfileContext, session: Session, online: boolean): Promise<Suggestion[]> {
  const resolved = resolveInput(input);
  if (!resolved) return [];
  const { data } = profile;
  const { engines, defaultId } = data.listEngines();
  const engine = engines.find((e) => e.id === defaultId) ?? engines[0];
  const text = input.trim();

  const first: Suggestion =
    resolved.kind === 'url'
      ? { kind: 'url', text, value: text, detail: 'Mở địa chỉ' }
      : { kind: 'search', text: resolved.query, value: `?${resolved.query}`, detail: `Tìm trên ${engine?.name ?? 'web'}` };

  const pages: Suggestion[] = [
    ...data.searchBookmarks(text, LOCAL_LIMIT).map((p) => ({ kind: 'bookmark' as const, text: p.title || p.url, value: p.url, detail: p.url })),
    ...data.searchHistory(text, LOCAL_LIMIT).map((p) => ({ kind: 'history' as const, text: p.title || p.url, value: p.url, detail: p.url }))
  ];
  // Khi tìm từ khóa, vài trang đã biết là đủ, để gợi ý của công cụ tìm kiếm không bị đẩy xuống cuối.
  const local = resolved.kind === 'search' ? pages.slice(0, LOCAL_LIMIT) : pages;
  // Không gửi địa chỉ website, hay nội dung gõ trong cửa sổ riêng tư, cho công cụ tìm kiếm.
  const remote =
    online && resolved.kind === 'search' && engine?.suggestUrl && !profile.isPrivate
      ? await remoteSuggestions(session, engine.suggestUrl, resolved.query)
      : [];

  const seen = new Set([first.value]);
  return [first, ...local, ...remote.map((q): Suggestion => ({ kind: 'search', text: q, value: `?${q}` }))].filter((s, i) => {
    if (i === 0) return true;
    if (seen.has(s.value)) return false;
    seen.add(s.value);
    return true;
  });
}
