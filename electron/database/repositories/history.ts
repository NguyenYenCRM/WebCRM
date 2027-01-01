import type { ProfileContext } from '../profile-context';
import type { Params } from '../db';
import { escapeLike, likePatterns, searchTextFor } from '../search-text';
import { DataError } from '../errors';
import * as check from '../validate';
import { SettingsRepository } from './settings';

/** Website bị bỏ khỏi "Truy cập gần đây": tên miền và lúc bỏ. */
const HIDDEN = 'newTab.hiddenSites';

export interface HistoryEntry {
  id: number;
  url: string;
  host: string;
  title: string;
  faviconUrl: string | null;
  visitedAt: number;
}

export interface HistoryDay {
  /** YYYY-MM-DD theo múi giờ của máy. */
  day: string;
  entries: HistoryEntry[];
}

export interface HistorySite {
  url: string;
  title: string;
  faviconUrl: string | null;
  visitCount: number;
  lastVisitedAt: number;
}

export interface HistoryQuery {
  text?: string;
  /** Từ thời điểm này (kể cả). */
  from?: number;
  /** Đến trước thời điểm này (không kể). */
  to?: number;
  limit?: number;
  /** Trang tiếp theo: truyền mục cuối cùng đã nhận. */
  after?: Pick<HistoryEntry, 'id' | 'visitedAt'>;
}

interface Row {
  id: number;
  url: string;
  host: string;
  title: string;
  favicon_url: string | null;
  visited_at: number;
}

const toEntry = (row: Row): HistoryEntry => ({
  id: row.id,
  url: row.url,
  host: row.host,
  title: row.title || row.url,
  faviconUrl: row.favicon_url,
  visitedAt: row.visited_at,
});

export class HistoryRepository {
  readonly #ctx: ProfileContext;
  readonly #readOnly: boolean;

  /** `readOnly` cho cửa sổ ẩn danh: vẫn gợi ý từ lịch sử cũ nhưng record() không ghi gì. */
  constructor(ctx: ProfileContext, readOnly = false) {
    this.#ctx = ctx;
    this.#readOnly = readOnly;
  }

  /**
   * Ghi một lượt truy cập và trả về mã của nó, dùng cho updateVisit().
   * Trả về null khi không ghi: cửa sổ ẩn danh, hoặc không phải trang http/https.
   */
  record(visit: { url: string; title?: string; faviconUrl?: string | null; visitedAt?: number }): number | null {
    if (this.#readOnly) return null;
    let address: string;
    try {
      address = check.url(visit.url, 'Địa chỉ', check.WEB_PROTOCOLS);
    } catch {
      return null;
    }
    const title = check.looseText(visit.title);
    return this.#ctx.db.run(
      `INSERT INTO history (profile_id, url, host, title, favicon_url, search_text, visited_at)
       VALUES ($profile, $url, $host, $title, $favicon, $search, $at)`,
      {
        profile: this.#ctx.profileId,
        url: address,
        host: new URL(address).hostname,
        title,
        favicon: check.favicon(visit.faviconUrl),
        search: searchTextFor(title, address),
        at: visit.visitedAt === undefined ? this.#ctx.now() : check.integer(visit.visitedAt, 'Thời gian'),
      },
    ).id;
  }

  /** Tiêu đề và favicon thường tới sau khi trang bắt đầu tải. Mục đã bị xóa thì bỏ qua. */
  updateVisit(id: number, changes: { title?: string; faviconUrl?: string | null }): void {
    if (this.#readOnly) return;
    const row = this.#ctx.db.get<Row>('SELECT * FROM history WHERE profile_id = $profile AND id = $id', {
      profile: this.#ctx.profileId,
      id: check.integer(id, 'Mã lịch sử'),
    });
    if (!row) return;
    const title = changes.title === undefined ? row.title : check.looseText(changes.title);
    this.#ctx.db.run(
      `UPDATE history SET title = $title, favicon_url = $favicon, search_text = $search
       WHERE profile_id = $profile AND id = $id`,
      {
        profile: this.#ctx.profileId,
        id,
        title,
        favicon: changes.faviconUrl === undefined ? row.favicon_url : check.favicon(changes.faviconUrl),
        search: searchTextFor(title, row.url),
      },
    );
  }

  /** Mới nhất trước. Có `text` thì tìm trong tiêu đề và địa chỉ, không phân biệt dấu. */
  list(query: HistoryQuery = {}): HistoryEntry[] {
    const where = ['profile_id = $profile'];
    const params: Params = {
      profile: this.#ctx.profileId,
      limit: check.limit(query.limit, 100, 1000),
    };
    if (query.from !== undefined) {
      where.push('visited_at >= $from');
      params.from = check.integer(query.from, 'from');
    }
    if (query.to !== undefined) {
      where.push('visited_at < $to');
      params.to = check.integer(query.to, 'to');
    }
    if (query.after) {
      where.push('(visited_at, id) < ($afterTime, $afterId)');
      params.afterTime = check.integer(query.after.visitedAt, 'after.visitedAt');
      params.afterId = check.integer(query.after.id, 'after.id');
    }
    likePatterns(check.looseText(query.text)).forEach((pattern, i) => {
      where.push(`search_text LIKE $p${i} ESCAPE '\\'`);
      params[`p${i}`] = pattern;
    });
    return this.#ctx.db
      .all<Row>(
        `SELECT * FROM history WHERE ${where.join(' AND ')} ORDER BY visited_at DESC, id DESC LIMIT $limit`,
        params,
      )
      .map(toEntry);
  }

  /** Như list(), nhóm theo ngày của máy. */
  listByDay(query: HistoryQuery = {}): HistoryDay[] {
    return groupByDay(this.list(query));
  }

  /** Gợi ý cho thanh địa chỉ: mỗi địa chỉ một dòng, trang hay vào nhất đứng trước. */
  suggest(text: string, count = 8): HistorySite[] {
    const patterns = likePatterns(check.looseText(text));
    return patterns.length === 0 ? [] : this.#sites(patterns, 'visit_count DESC, last_visited DESC', count);
  }

  /** "Website truy cập gần đây" của trang New Tab. */
  recentSites(count = 8): HistorySite[] {
    return this.#sites([], 'last_visited DESC', count);
  }

  hiddenSites(): Map<string, number> {
    return new Map(Object.entries(new SettingsRepository(this.#ctx).get<Record<string, number>>(HIDDEN, {})));
  }

  /** Ẩn tới lần truy cập sau. Các lượt xem trong lịch sử giữ nguyên. */
  hideSite(host: string, hidden: boolean): void {
    this.#assertWritable();
    const sites = this.hiddenSites();
    if (hidden) sites.set(host, this.#ctx.now());
    else sites.delete(host);
    this.#saveHidden(sites);
  }

  delete(ids: number | readonly number[]): number {
    this.#assertWritable();
    const list = (Array.isArray(ids) ? ids : [ids]).map((id) => check.integer(id, 'Mã lịch sử'));
    return this.#removing(() =>
      this.#ctx.db.transaction(() =>
        list.reduce((total, id) => total + this.#delete('AND id = $id', { id }), 0),
      ),
    );
  }

  /** Xóa trong khoảng [from, to). */
  deleteRange(from: number, to: number): number {
    this.#assertWritable();
    if (check.integer(to, 'to') <= check.integer(from, 'from')) {
      throw new DataError('VALIDATION', 'Thời điểm kết thúc phải sau thời điểm bắt đầu.');
    }
    return this.#removing(() =>
      this.#delete('AND visited_at >= $from AND visited_at < $to', { from, to }),
    );
  }

  /** Xóa mọi trang của một website, kể cả tên miền con: "vnexpress.net" gồm cả "www." và "e.". */
  deleteSite(site: string): number {
    this.#assertWritable();
    const host = check.host(site);
    return this.#removing(() =>
      this.#delete(`AND (host = $host OR host LIKE $sub ESCAPE '\\')`, {
        host,
        sub: `%.${escapeLike(host)}`,
      }),
    );
  }

  clear(): number {
    this.#assertWritable();
    return this.#removing(() => this.#delete('', {}));
  }

  #sites(patterns: string[], order: string, count: number): HistorySite[] {
    const clauses = patterns.map((_, i) => `AND search_text LIKE $p${i} ESCAPE '\\'`).join(' ');
    // Với MAX(), SQLite lấy các cột còn lại từ đúng dòng có giá trị lớn nhất, tức lượt xem mới nhất.
    return this.#ctx.db
      .all<Row & { visit_count: number; last_visited: number }>(
        `SELECT url, title, favicon_url, COUNT(*) AS visit_count, MAX(visited_at) AS last_visited
         FROM history WHERE profile_id = $profile ${clauses}
         GROUP BY url ORDER BY ${order} LIMIT $limit`,
        {
          profile: this.#ctx.profileId,
          limit: check.limit(count, 8, 100),
          ...Object.fromEntries(patterns.map((pattern, i) => [`p${i}`, pattern])),
        },
      )
      .map((row) => ({
        url: row.url,
        title: row.title || row.url,
        faviconUrl: row.favicon_url,
        visitCount: row.visit_count,
        lastVisitedAt: row.last_visited,
      }));
  }

  #delete(condition: string, params: Params): number {
    return this.#ctx.db.run(`DELETE FROM history WHERE profile_id = $profile ${condition}`, {
      profile: this.#ctx.profileId,
      ...params,
    }).changes;
  }

  #removing(work: () => number): number {
    const removed = work();
    // Biểu tượng cũng cho biết đã vào website nào, nên không được ở lại lâu hơn lịch sử.
    this.#ctx.db.run(
      `DELETE FROM site_icons WHERE profile_id = $profile
       AND host NOT IN (SELECT host FROM history WHERE profile_id = $profile)`,
      { profile: this.#ctx.profileId },
    );
    // Danh sách website đã ẩn cũng vậy.
    const hidden = this.hiddenSites();
    if (hidden.size > 0) this.#saveHidden(hidden);
    if (removed > 0) this.#ctx.db.flushDeleted();
    return removed;
  }

  /** Chỉ giữ website còn trong lịch sử. */
  #saveHidden(sites: Map<string, number>): void {
    const kept = [...sites].filter(([host]) =>
      this.#ctx.db.get('SELECT 1 FROM history WHERE profile_id = $profile AND host = $host LIMIT 1', { profile: this.#ctx.profileId, host }),
    );
    const settings = new SettingsRepository(this.#ctx);
    if (kept.length > 0) settings.set(HIDDEN, Object.fromEntries(kept));
    else settings.reset(HIDDEN);
  }

  #assertWritable(): void {
    if (this.#readOnly) {
      throw new DataError('READONLY', 'Hãy xóa lịch sử từ cửa sổ thường, không phải cửa sổ riêng tư.');
    }
  }
}

export function groupByDay(entries: readonly HistoryEntry[]): HistoryDay[] {
  return [...Map.groupBy(entries, (entry) => localDay(entry.visitedAt))].map(([day, items]) => ({
    day,
    entries: items,
  }));
}

function localDay(time: number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
