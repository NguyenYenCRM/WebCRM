import { DataError } from '../errors';
import type { ProfileContext } from '../profile-context';
import * as check from '../validate';

/** Lối tắt người dùng tự thêm trên trang New Tab. */
export interface Shortcut {
  id: number;
  title: string;
  url: string;
  iconUrl: string | null;
}

interface Row {
  id: number;
  title: string;
  url: string;
  icon_url: string | null;
}

const toShortcut = (row: Row): Shortcut => ({
  id: row.id,
  title: row.title,
  url: row.url,
  iconUrl: row.icon_url,
});

export class ShortcutsRepository {
  readonly #ctx: ProfileContext;

  constructor(ctx: ProfileContext) {
    this.#ctx = ctx;
  }

  list(): Shortcut[] {
    return this.#ctx.db
      .all<Row>('SELECT * FROM new_tab_shortcuts WHERE profile_id = $profile ORDER BY position, id', {
        profile: this.#ctx.profileId,
      })
      .map(toShortcut);
  }

  get(id: number): Shortcut {
    const row = this.#ctx.db.get<Row>(
      'SELECT * FROM new_tab_shortcuts WHERE profile_id = $profile AND id = $id',
      { profile: this.#ctx.profileId, id: check.integer(id, 'Mã lối tắt') },
    );
    if (!row) throw new DataError('NOT_FOUND', 'Không tìm thấy lối tắt.');
    return toShortcut(row);
  }

  add(input: { url: string; title?: string; iconUrl?: string | null }): Shortcut {
    const address = this.#freeUrl(input.url);
    const { id } = this.#ctx.db.run(
      `INSERT INTO new_tab_shortcuts (profile_id, title, url, icon_url, position)
       VALUES ($profile, $title, $url, $icon,
               (SELECT COALESCE(MAX(position) + 1, 0) FROM new_tab_shortcuts WHERE profile_id = $profile))`,
      {
        profile: this.#ctx.profileId,
        title: check.looseText(input.title, 200) || new URL(address).hostname,
        url: address,
        icon: check.favicon(input.iconUrl),
      },
    );
    return this.get(id);
  }

  update(id: number, changes: { url?: string; title?: string; iconUrl?: string | null }): Shortcut {
    const current = this.get(id);
    const address = changes.url === undefined ? current.url : this.#freeUrl(changes.url, id);
    const inherited = address === current.url ? current.iconUrl : null;
    this.#ctx.db.run(
      `UPDATE new_tab_shortcuts SET title = $title, url = $url, icon_url = $icon
       WHERE profile_id = $profile AND id = $id`,
      {
        profile: this.#ctx.profileId,
        id,
        title: changes.title === undefined ? current.title : check.text(changes.title, 'Tên lối tắt', 200),
        url: address,
        icon: changes.iconUrl === undefined ? inherited : check.favicon(changes.iconUrl),
      },
    );
    return this.get(id);
  }

  delete(id: number): void {
    this.get(id);
    this.#ctx.db.run('DELETE FROM new_tab_shortcuts WHERE profile_id = $profile AND id = $id', {
      profile: this.#ctx.profileId,
      id,
    });
  }

  /** Truyền đủ mã của mọi lối tắt theo thứ tự mới, sau khi kéo thả. */
  reorder(ids: readonly number[]): void {
    this.#ctx.db.transaction(() => {
      const known = new Set(this.list().map((shortcut) => shortcut.id));
      if (ids.length !== known.size || new Set(ids).size !== ids.length || !ids.every((id) => known.has(id))) {
        throw new DataError('CONFLICT', 'Danh sách lối tắt đã thay đổi, hãy tải lại.');
      }
      ids.forEach((id, position) => {
        this.#ctx.db.run(
          'UPDATE new_tab_shortcuts SET position = $position WHERE profile_id = $profile AND id = $id',
          { profile: this.#ctx.profileId, id, position },
        );
      });
    });
  }

  #freeUrl(value: string, exceptId?: number): string {
    const address = check.url(value, 'Địa chỉ', check.WEB_PROTOCOLS);
    if (this.list().some((shortcut) => shortcut.id !== exceptId && shortcut.url === address)) {
      throw new DataError('CONFLICT', 'Lối tắt tới địa chỉ này đã có.');
    }
    return address;
  }
}
