import { randomUUID } from 'node:crypto';
import type { SyncStore } from '../../../shared/sync/engine';
import { merge, type Base, type Kind, type Known, type LiveItem, type LocalNode, type PushItem, type RemoteItem } from '../../../shared/sync/merge';
import type { ProfileContext } from '../profile-context';
import type { BookmarksRepository } from './bookmarks';
import { favicon } from '../validate';

interface NodeRow {
  kind: Kind;
  id: number;
  parent: number;
  position: number;
  title: string;
  url: string;
  icon: string | null;
  created_at: number;
  updated_at: number;
}
interface ItemRow {
  id: string;
  kind: Kind;
  local_id: number | null;
  seq: number;
  base: string | null;
  seen: string | null;
}

const NODES = `
  SELECT 'folder' AS kind, id, parent_id AS parent, position, title, '' AS url, NULL AS icon, created_at, updated_at
    FROM bookmark_folders WHERE profile_id = $profile AND kind = 'normal'
  UNION ALL
  SELECT 'bookmark', id, folder_id, position, title, url, favicon_url, created_at, updated_at
    FROM bookmarks WHERE profile_id = $profile
  ORDER BY position`;

const keyOf = (kind: Kind, id: number): string => `${kind}:${id}`;
const localId = (key: string): number => Number(key.slice(key.indexOf(':') + 1));

/** Nối dấu trang của một hồ sơ với phép gộp trong shared/sync. Không biết gì về mạng. */
export class SyncRepository implements SyncStore {
  readonly #ctx: ProfileContext;
  readonly #bookmarks: BookmarksRepository;

  constructor(ctx: ProfileContext, bookmarks: BookmarksRepository) {
    this.#ctx = ctx;
    this.#bookmarks = bookmarks;
  }

  /** Tài khoản mà sổ ghi nhớ hiện tại thuộc về; null khi hồ sơ chưa từng đồng bộ. */
  account(): string | null {
    return this.#state()?.account ?? null;
  }

  cursor(): number {
    return this.#state()?.cursor ?? 0;
  }

  /** Gắn hồ sơ với một tài khoản. Đổi tài khoản thì quên sổ cũ; dấu trang trên máy vẫn còn nguyên. */
  link(account: string): void {
    if (this.account() === account) return;
    this.#ctx.db.transaction(() => {
      const params = { profile: this.#ctx.profileId };
      this.#ctx.db.run('DELETE FROM sync_items WHERE profile_id = $profile', params);
      this.#ctx.db.run('DELETE FROM sync_state WHERE profile_id = $profile', params);
      this.#ctx.db.run('INSERT INTO sync_state (profile_id, account, cursor) VALUES ($profile, $account, 0)', { ...params, account });
    });
  }

  merge(remote: RemoteItem[], cursor: number): { push: PushItem[]; changed: boolean } {
    return this.#ctx.db.transaction(() => {
      const before = this.#nodes();
      const knownBefore = this.#known();
      const { live, known, push } = merge({
        local: this.#toLocal(before), known: knownBefore, remote, newId: randomUUID, now: this.#ctx.now()
      });
      const { keys, changed } = this.#write(live, new Map(before.map((n) => [keyOf(n.kind, n.id), n])));
      const stored = new Map((changed ? this.#nodes() : before).map((n) => [keyOf(n.kind, n.id), n]));
      const wanted = new Map(live.map((i) => [i.id, i]));
      const old = new Map(knownBefore.map((k) => [k.id, k]));
      this.#remember(known.map((k) => {
        const key = keys.get(k.id) ?? k.key;
        const node = key ? stored.get(key) : undefined;
        const item = wanted.get(k.id);
        return { ...k, key, kind: item?.kind ?? k.base!.kind, seen: k.base && node && item ? seenAfterMerge(item, node, k.base, old.get(k.id)) : null };
      }));
      this.#ctx.db.run('UPDATE sync_state SET cursor = $cursor WHERE profile_id = $profile', { profile: this.#ctx.profileId, cursor });
      return { push, changed };
    });
  }

  pushed(items: PushItem[], seq: number): void {
    this.#ctx.db.transaction(() => {
      const old = new Map(this.#known().map((k) => [k.id, k]));
      for (const { id, icon, seq: _seq, ...content } of items) {
        const { base, seen } = old.get(id)!;
        // Trường vừa gửi lên là đúng chữ trên máy; trường không đổi giữ ghi nhớ cũ.
        const field = (name: 'title' | 'url'): string => (base && seen && content[name] === base[name] ? seen[name] : content[name]);
        this.#ctx.db.run(
          `UPDATE sync_items SET seq = $seq, base = $base, seen = $seen, local_id = CASE WHEN $deleted = 1 THEN NULL ELSE local_id END
           WHERE profile_id = $profile AND id = $id`,
          { profile: this.#ctx.profileId, id, seq, base: JSON.stringify(sorted({ ...content, hasIcon: icon !== null })),
            seen: content.deleted ? null : JSON.stringify({ title: field('title'), url: field('url') }), deleted: content.deleted ? 1 : 0 }
        );
      }
      // Không máy nào ghi xen vào giữa thì lần sau khỏi tải lại chính những mục vừa gửi.
      this.#ctx.db.run('UPDATE sync_state SET cursor = $seq WHERE profile_id = $profile AND cursor = $seq - 1', { profile: this.#ctx.profileId, seq });
    });
  }

  #state(): { account: string; cursor: number } | undefined {
    return this.#ctx.db.get('SELECT account, cursor FROM sync_state WHERE profile_id = $profile', { profile: this.#ctx.profileId });
  }

  #nodes(): NodeRow[] {
    return this.#ctx.db.all<NodeRow>(NODES, { profile: this.#ctx.profileId });
  }

  #roots(): Map<number, string> {
    return new Map((['bar', 'other'] as const).map((kind) => [this.#bookmarks.root(kind).id, kind]));
  }

  #toLocal(rows: NodeRow[]): LocalNode[] {
    const roots = this.#roots();
    return rows.map((n) => ({
      key: keyOf(n.kind, n.id), kind: n.kind, parent: roots.get(n.parent) ?? keyOf('folder', n.parent), title: n.title, url: n.url,
      icon: n.icon?.startsWith('data:image/') ? favicon(n.icon) : null, createdAt: n.created_at, editedAt: n.updated_at
    }));
  }

  #known(): (Known & { kind: Kind })[] {
    return this.#ctx.db
      .all<ItemRow>('SELECT * FROM sync_items WHERE profile_id = $profile', { profile: this.#ctx.profileId })
      .map(({ id, kind, local_id, seq, base, seen }) => ({
        id, kind, seq, key: local_id === null ? null : keyOf(kind, local_id),
        base: base === null ? null : JSON.parse(base) as Base, seen: seen === null ? null : JSON.parse(seen) as Known['seen']
      }));
  }

  /** Chỉ ghi những dòng đã đổi. */
  #remember(items: (Known & { kind: Kind })[]): void {
    const row = ({ id, kind, key, seq, base, seen }: Known & { kind: Kind }) => ({
      id, kind, seq, local: key === null ? null : localId(key), base: base && JSON.stringify(sorted(base)), seen: seen && JSON.stringify(seen)
    });
    const old = new Map(this.#known().map((k) => [k.id, JSON.stringify(row(k))]));
    const profile = this.#ctx.profileId;
    for (const item of items.map(row)) {
      const same = old.get(item.id) === JSON.stringify(item);
      old.delete(item.id);
      if (same) continue;
      this.#ctx.db.run(
        `INSERT INTO sync_items (profile_id, id, kind, local_id, seq, base, seen) VALUES ($profile, $id, $kind, $local, $seq, $base, $seen)
         ON CONFLICT DO UPDATE SET local_id = excluded.local_id, seq = excluded.seq, base = excluded.base, seen = excluded.seen`,
        { profile, ...item }
      );
    }
    for (const id of old.keys()) this.#ctx.db.run('DELETE FROM sync_items WHERE profile_id = $profile AND id = $id', { profile, id });
  }

  /** Đưa cây trên máy về đúng như `live`. Chuyển mọi mục còn dùng về chỗ trước, rồi mới xóa phần thừa. */
  #write(live: LiveItem[], before: Map<string, NodeRow>): { keys: Map<string, string>; changed: boolean } {
    const db = this.#ctx.db;
    const profile = this.#ctx.profileId;
    const folders = new Map([...this.#roots()].map(([id, kind]) => [kind, id]));
    const counts = new Map<number, number>();
    const keys = new Map<string, string>();
    const kept = new Set<string>();
    let changed = false;

    for (const item of live) {
      const folder = item.kind === 'folder';
      const parent = folders.get(item.parent)!;
      const position = counts.get(parent) ?? 0;
      counts.set(parent, position + 1);
      let node = item.key === null ? undefined : before.get(item.key);
      if (!node) {
        const { id } = folder
          ? this.#bookmarks.createFolder({ title: item.title.trim() || 'Thư mục không tên', parentId: parent, createdAt: item.createdAt })
          : this.#bookmarks.add({ url: item.url, title: item.title, folderId: parent, faviconUrl: item.icon, createdAt: item.createdAt });
        db.run(`UPDATE ${table(item.kind)} SET position = $position, updated_at = $edited WHERE id = $id`, { id, position, edited: item.editedAt });
        node = { kind: item.kind, id } as NodeRow;
        changed = true;
      } else {
        const title = item.title.trim() || node.title;
        if (this.#differs(item, node)) {
          if (folder) this.#bookmarks.renameFolder(node.id, title);
          else this.#bookmarks.update(node.id, { title, url: item.url });
          db.run(`UPDATE ${table(item.kind)} SET updated_at = $edited WHERE id = $id`, { id: node.id, edited: item.editedAt });
          changed = true;
        }
        if (!folder && item.icon && !node.icon) {
          db.run('UPDATE bookmarks SET favicon_url = $icon WHERE id = $id', { id: node.id, icon: favicon(item.icon) });
          changed = true;
        }
        if (node.parent !== parent || node.position !== position) {
          db.run(
            `UPDATE ${table(item.kind)} SET ${folder ? 'parent_id' : 'folder_id'} = $parent, position = $position WHERE profile_id = $profile AND id = $id`,
            { profile, id: node.id, parent, position }
          );
          changed = true;
        }
      }
      const key = keyOf(item.kind, node.id);
      keys.set(item.id, key);
      kept.add(key);
      if (folder) folders.set(item.id, node.id);
    }
    for (const [key, { kind, id }] of before) {
      if (kept.has(key)) continue;
      db.run(`DELETE FROM ${table(kind)} WHERE profile_id = $profile AND id = $id`, { profile, id });
      changed = true;
    }
    return { keys, changed };
  }

  /** So với bản mà máy này đã chuẩn hóa, để khác biệt nhỏ về cách ghi địa chỉ không bị coi là sửa. */
  #differs(item: LiveItem, node: NodeRow): boolean {
    const row = this.#ctx.db.get<{ base: string | null; seen: string | null }>(
      'SELECT base, seen FROM sync_items WHERE profile_id = $profile AND id = $id', { profile: this.#ctx.profileId, id: item.id }
    );
    const base = row?.base ? JSON.parse(row.base) as Base : null;
    const seen = row?.seen ? JSON.parse(row.seen) as NonNullable<Known['seen']> : null;
    const matches = (field: 'title' | 'url'): boolean =>
      item[field] === node[field] || (base !== null && seen !== null && item[field] === base[field] && node[field] === seen[field]);
    return !matches('title') || !matches('url');
  }
}

/**
 * Chữ mà máy này đang lưu cho bản của máy chủ. Trường còn chờ gửi thì không được ghi chữ mới vào đây:
 * nếu ghi, lần sau sẽ tưởng là chưa sửa gì và bỏ mất thay đổi khi lần gửi này không thành.
 */
function seenAfterMerge(item: LiveItem, node: NodeRow, base: Base, old: Known | undefined): NonNullable<Known['seen']> {
  const field = (name: 'title' | 'url'): string => {
    if (item[name] === base[name]) return node[name];
    return old?.seen && old.base?.[name] === base[name] ? old.seen[name] : base[name];
  };
  return { title: field('title'), url: field('url') };
}

const table = (kind: Kind): string => (kind === 'folder' ? 'bookmark_folders' : 'bookmarks');

/** Thứ tự trường cố định, để so được hai bản ghi bằng chuỗi. */
function sorted(base: Base): Base {
  const { kind, parent, title, url, rank, deleted, createdAt, editedAt, hasIcon } = base;
  return { kind, parent, title, url, rank, deleted, createdAt, editedAt, hasIcon };
}
