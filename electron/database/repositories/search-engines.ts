import type { Database } from '../db';
import { DataError } from '../errors';
import type { ProfileContext } from '../profile-context';
import * as check from '../validate';

export interface SearchEngine {
  id: number;
  name: string;
  /** Có %s ở chỗ đặt từ khóa. */
  searchUrl: string;
  suggestUrl: string | null;
  isDefault: boolean;
  isBuiltin: boolean;
}

interface Row {
  id: number;
  builtin_key: string | null;
  name: string;
  search_url: string;
  suggest_url: string | null;
  is_default: number;
}

const BUILTIN = [
  {
    key: 'google',
    name: 'Google',
    search: 'https://www.google.com/search?q=%s',
    suggest: 'https://suggestqueries.google.com/complete/search?client=firefox&q=%s',
  },
  {
    key: 'bing',
    name: 'Bing',
    search: 'https://www.bing.com/search?q=%s',
    suggest: 'https://api.bing.com/osjson.aspx?query=%s',
  },
  {
    key: 'duckduckgo',
    name: 'DuckDuckGo',
    search: 'https://duckduckgo.com/?q=%s',
    suggest: 'https://duckduckgo.com/ac/?q=%s&type=list',
  },
  {
    key: 'yahoo',
    name: 'Yahoo',
    search: 'https://search.yahoo.com/search?p=%s',
    suggest: 'https://ff.search.yahoo.com/gossip?output=fxjson&command=%s',
  },
] as const;

const toEngine = (row: Row): SearchEngine => ({
  id: row.id,
  name: row.name,
  searchUrl: row.search_url,
  suggestUrl: row.suggest_url,
  isDefault: row.is_default === 1,
  isBuiltin: row.builtin_key !== null,
});

export function seedSearchEngines(db: Database, profileId: string): void {
  BUILTIN.forEach((engine, position) => {
    db.run(
      `INSERT INTO search_engines (profile_id, builtin_key, name, search_url, suggest_url, is_default, position)
       VALUES ($profile, $key, $name, $search, $suggest, $default, $position)`,
      {
        profile: profileId,
        key: engine.key,
        name: engine.name,
        search: engine.search,
        suggest: engine.suggest,
        default: position === 0 ? 1 : 0,
        position,
      },
    );
  });
}

export function buildSearchUrl(template: string, query: string): string {
  // Dùng hàm thay thế để ký tự $ trong từ khóa không bị hiểu là mẫu.
  return template.replaceAll('%s', () => encodeURIComponent(query.toWellFormed()));
}

function template(value: unknown, field: string): string {
  const raw = check.text(value, field, 4000);
  if (!raw.includes('%s')) {
    throw new DataError('VALIDATION', `${field} phải có %s ở chỗ đặt từ khóa.`);
  }
  // Thử với một từ khóa để chắc rằng kết quả là URL web, và %s không nằm ở tên miền.
  const sample = new URL(check.url(buildSearchUrl(raw, 'webcrm-a'), field, check.WEB_PROTOCOLS));
  const other = new URL(check.url(buildSearchUrl(raw, 'webcrm-b'), field, check.WEB_PROTOCOLS));
  if (sample.origin !== other.origin || /^https?:\/\/[^/?#]*@/i.test(raw)) {
    throw new DataError('VALIDATION', `${field} không hợp lệ.`);
  }
  return raw;
}

export class SearchEnginesRepository {
  readonly #ctx: ProfileContext;

  constructor(ctx: ProfileContext) {
    this.#ctx = ctx;
  }

  list(): SearchEngine[] {
    return this.#ctx.db
      .all<Row>('SELECT * FROM search_engines WHERE profile_id = $profile ORDER BY position, id', {
        profile: this.#ctx.profileId,
      })
      .map(toEngine);
  }

  get(id: number): SearchEngine {
    const row = this.#ctx.db.get<Row>(
      'SELECT * FROM search_engines WHERE profile_id = $profile AND id = $id',
      { profile: this.#ctx.profileId, id: check.integer(id, 'Mã công cụ tìm kiếm') },
    );
    if (!row) throw new DataError('NOT_FOUND', 'Không tìm thấy công cụ tìm kiếm.');
    return toEngine(row);
  }

  default(): SearchEngine {
    const row = this.#ctx.db.get<Row>(
      'SELECT * FROM search_engines WHERE profile_id = $profile AND is_default = 1',
      { profile: this.#ctx.profileId },
    );
    return toEngine(row!);
  }

  /** URL tìm kiếm cho thanh địa chỉ, theo công cụ mặc định hoặc công cụ được chọn. */
  searchUrl(query: string, engineId?: number): string {
    const engine = engineId === undefined ? this.default() : this.get(engineId);
    return buildSearchUrl(engine.searchUrl, check.text(query, 'Từ khóa'));
  }

  add(input: { name: string; searchUrl: string; suggestUrl?: string | null }): SearchEngine {
    const { id } = this.#ctx.db.run(
      `INSERT INTO search_engines (profile_id, builtin_key, name, search_url, suggest_url, is_default, position)
       VALUES ($profile, NULL, $name, $search, $suggest, 0,
               (SELECT COALESCE(MAX(position) + 1, 0) FROM search_engines WHERE profile_id = $profile))`,
      {
        profile: this.#ctx.profileId,
        name: this.#freeName(input.name),
        search: template(input.searchUrl, 'URL tìm kiếm'),
        suggest: input.suggestUrl ? template(input.suggestUrl, 'URL gợi ý') : null,
      },
    );
    return this.get(id);
  }

  update(id: number, changes: { name?: string; searchUrl?: string; suggestUrl?: string | null }): SearchEngine {
    const current = this.get(id);
    this.#ctx.db.run(
      `UPDATE search_engines SET name = $name, search_url = $search, suggest_url = $suggest
       WHERE profile_id = $profile AND id = $id`,
      {
        profile: this.#ctx.profileId,
        id,
        name: changes.name === undefined ? current.name : this.#freeName(changes.name, id),
        search: changes.searchUrl === undefined ? current.searchUrl : template(changes.searchUrl, 'URL tìm kiếm'),
        suggest:
          changes.suggestUrl === undefined
            ? current.suggestUrl
            : changes.suggestUrl
              ? template(changes.suggestUrl, 'URL gợi ý')
              : null,
      },
    );
    return this.get(id);
  }

  setDefault(id: number): void {
    this.#ctx.db.transaction(() => {
      this.get(id);
      const params = { profile: this.#ctx.profileId };
      // Bỏ mặc định cũ trước, vì chỉ mục duy nhất không cho hai mặc định cùng lúc.
      this.#ctx.db.run('UPDATE search_engines SET is_default = 0 WHERE profile_id = $profile', params);
      this.#ctx.db.run('UPDATE search_engines SET is_default = 1 WHERE profile_id = $profile AND id = $id', {
        ...params,
        id,
      });
    });
  }

  /** Xóa công cụ mặc định thì công cụ đứng đầu danh sách còn lại thành mặc định. */
  delete(id: number): void {
    this.#ctx.db.transaction(() => {
      const target = this.get(id);
      const next = this.list().find((engine) => engine.id !== id);
      if (!next) throw new DataError('CONFLICT', 'Phải còn ít nhất một công cụ tìm kiếm.');
      this.#ctx.db.run('DELETE FROM search_engines WHERE profile_id = $profile AND id = $id', {
        profile: this.#ctx.profileId,
        id,
      });
      if (target.isDefault) this.setDefault(next.id);
    });
  }

  #freeName(value: string, exceptId?: number): string {
    const name = check.text(value, 'Tên công cụ tìm kiếm', 100);
    const taken = this.list().some(
      (engine) => engine.id !== exceptId && engine.name.toLowerCase() === name.toLowerCase(),
    );
    if (taken) throw new DataError('CONFLICT', `Đã có công cụ tìm kiếm tên "${name}".`);
    return name;
  }
}
