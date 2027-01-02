import type { Database } from '../db';
import { DataError } from '../errors';
import type { ProfileContext } from '../profile-context';
import { likePatterns, normalizeForSearch, searchTextFor } from '../search-text';
import * as check from '../validate';

export type FolderKind = 'bar' | 'other' | 'normal';

export interface BookmarkFolder {
  type: 'folder';
  id: number;
  /** null với hai thư mục gốc: thanh dấu trang và "Dấu trang khác". */
  parentId: number | null;
  kind: FolderKind;
  title: string;
  createdAt: number;
}

export interface Bookmark {
  type: 'bookmark';
  id: number;
  folderId: number;
  title: string;
  url: string;
  faviconUrl: string | null;
  createdAt: number;
}

export type BookmarkNode = BookmarkFolder | Bookmark;
export type BookmarkTree = BookmarkFolder & { children: (BookmarkTree | Bookmark)[] };
export type NodeRef = Pick<BookmarkNode, 'type' | 'id'>;

interface FolderRow {
  id: number;
  parent_id: number | null;
  kind: FolderKind;
  title: string;
  position: number;
  created_at: number;
}

interface BookmarkRow {
  id: number;
  folder_id: number;
  title: string;
  url: string;
  favicon_url: string | null;
  position: number;
  created_at: number;
}

const toFolder = (row: FolderRow): BookmarkFolder => ({
  type: 'folder',
  id: row.id,
  parentId: row.parent_id,
  kind: row.kind,
  title: row.title,
  createdAt: row.created_at,
});

const toBookmark = (row: BookmarkRow): Bookmark => ({
  type: 'bookmark',
  id: row.id,
  folderId: row.folder_id,
  title: row.title,
  url: row.url,
  faviconUrl: row.favicon_url,
  createdAt: row.created_at,
});

export function seedBookmarkRoots(db: Database, profileId: string, now: number): void {
  for (const [kind, title, position] of [
    ['bar', 'Thanh dấu trang', 0],
    ['other', 'Dấu trang khác', 1],
  ] as const) {
    db.run(
      `INSERT INTO bookmark_folders (profile_id, parent_id, kind, title, position, created_at, updated_at)
       VALUES ($profile, NULL, $kind, $title, $position, $now, $now)`,
      { profile: profileId, kind, title, position, now },
    );
  }
}

/**
 * Thư mục và dấu trang trong cùng một thư mục dùng chung một dãy `position`,
 * nên xếp xen kẽ được như trong Chrome.
 */
export class BookmarksRepository {
  readonly #ctx: ProfileContext;

  constructor(ctx: ProfileContext) {
    this.#ctx = ctx;
  }

  root(kind: 'bar' | 'other'): BookmarkFolder {
    return toFolder(
      this.#db.get<FolderRow>(
        'SELECT * FROM bookmark_folders WHERE profile_id = $profile AND kind = $kind',
        { profile: this.#profile, kind: check.oneOf(kind, ['bar', 'other'], 'Thư mục gốc') },
      )!,
    );
  }

  count(): number {
    return this.#db.get<{ n: number }>('SELECT COUNT(*) AS n FROM bookmarks WHERE profile_id = $profile', { profile: this.#profile })!.n;
  }

  get(id: number): Bookmark {
    const row = this.#db.get<BookmarkRow>(
      'SELECT * FROM bookmarks WHERE profile_id = $profile AND id = $id',
      { profile: this.#profile, id: check.integer(id, 'Mã dấu trang') },
    );
    if (!row) throw new DataError('NOT_FOUND', 'Không tìm thấy dấu trang.');
    return toBookmark(row);
  }

  getFolder(id: number): BookmarkFolder {
    const row = this.#db.get<FolderRow>(
      'SELECT * FROM bookmark_folders WHERE profile_id = $profile AND id = $id',
      { profile: this.#profile, id: check.integer(id, 'Mã thư mục') },
    );
    if (!row) throw new DataError('NOT_FOUND', 'Không tìm thấy thư mục.');
    return toFolder(row);
  }

  /** Các mục nằm trực tiếp trong thư mục, đúng thứ tự hiển thị. */
  children(folderId: number): BookmarkNode[] {
    const params = { folder: this.getFolder(folderId).id };
    const folders = this.#db.all<FolderRow>(
      'SELECT * FROM bookmark_folders WHERE parent_id = $folder',
      params,
    );
    const bookmarks = this.#db.all<BookmarkRow>(
      'SELECT * FROM bookmarks WHERE folder_id = $folder',
      params,
    );
    return sortNodes(folders, bookmarks);
  }

  /** Toàn bộ cây: [thanh dấu trang, dấu trang khác]. */
  tree(): BookmarkTree[] {
    const params = { profile: this.#profile };
    const folders = this.#db.all<FolderRow>(
      'SELECT * FROM bookmark_folders WHERE profile_id = $profile ORDER BY position',
      params,
    );
    const bookmarks = this.#db.all<BookmarkRow>(
      'SELECT * FROM bookmarks WHERE profile_id = $profile',
      params,
    );
    const folderById = new Map(folders.map((row) => [row.id, row]));
    const foldersByParent = Map.groupBy(folders, (row) => row.parent_id);
    const bookmarksByFolder = Map.groupBy(bookmarks, (row) => row.folder_id);
    const build = (row: FolderRow): BookmarkTree => ({
      ...toFolder(row),
      children: sortNodes(foldersByParent.get(row.id) ?? [], bookmarksByFolder.get(row.id) ?? []).map(
        (node) => (node.type === 'bookmark' ? node : build(folderById.get(node.id)!)),
      ),
    });
    return (foldersByParent.get(null) ?? []).map(build);
  }

  /** Mặc định thêm vào cuối thanh dấu trang. Tên để trống thì dùng địa chỉ. */
  add(input: {
    url: string;
    title?: string;
    folderId?: number;
    faviconUrl?: string | null;
    index?: number;
    createdAt?: number;
  }): Bookmark {
    const address = check.url(input.url);
    const title = check.looseText(input.title) || address;
    return this.#db.transaction(() => {
      const folder = input.folderId === undefined ? this.root('bar') : this.getFolder(input.folderId);
      const now = this.#ctx.now();
      const { id } = this.#db.run(
        `INSERT INTO bookmarks
           (profile_id, folder_id, title, url, favicon_url, search_text, position, created_at, updated_at)
         VALUES ($profile, $folder, $title, $url, $favicon, $search, $position, $created, $now)`,
        {
          profile: this.#profile,
          folder: folder.id,
          title,
          url: address,
          favicon: check.favicon(input.faviconUrl),
          search: searchTextFor(title, address),
          position: this.#nextPosition(folder.id),
          created: input.createdAt === undefined ? now : check.integer(input.createdAt, 'Ngày tạo'),
          now,
        },
      );
      if (input.index !== undefined) this.#place({ type: 'bookmark', id }, folder.id, input.index);
      return this.get(id);
    });
  }

  update(id: number, changes: { title?: string; url?: string; faviconUrl?: string | null }): Bookmark {
    const current = this.get(id);
    const address = changes.url === undefined ? current.url : check.url(changes.url);
    const title = changes.title === undefined ? current.title : check.text(changes.title, 'Tên dấu trang');
    // Đổi địa chỉ thì favicon cũ không còn đúng.
    const inherited = address === current.url ? current.faviconUrl : null;
    this.#db.run(
      `UPDATE bookmarks SET title = $title, url = $url, favicon_url = $favicon, search_text = $search,
              updated_at = $now
       WHERE profile_id = $profile AND id = $id`,
      {
        profile: this.#profile,
        id: current.id,
        title,
        url: address,
        favicon: changes.faviconUrl === undefined ? inherited : check.favicon(changes.faviconUrl),
        search: searchTextFor(title, address),
        now: this.#ctx.now(),
      },
    );
    return this.get(id);
  }

  /** Biểu tượng không phải nội dung người dùng sửa, nên giờ sửa giữ nguyên để không lấn át thay đổi thật ở máy khác. */
  setIcon(id: number, icon: string | null): Bookmark {
    this.#db.run('UPDATE bookmarks SET favicon_url = $icon WHERE profile_id = $profile AND id = $id', {
      profile: this.#profile, id: this.get(id).id, icon: check.favicon(icon),
    });
    return this.get(id);
  }

  /** Ghi nhiều biểu tượng trong một lần, để ổ đĩa không phải ghi riêng cho từng dấu trang. */
  setIcons(icons: Iterable<readonly [id: number, icon: string]>): void {
    this.#db.transaction(() => {
      for (const [id, icon] of icons) this.setIcon(id, icon);
    });
  }

  createFolder(input: { title: string; parentId?: number; index?: number; createdAt?: number }): BookmarkFolder {
    const title = check.text(input.title, 'Tên thư mục');
    return this.#db.transaction(() => {
      const parent = input.parentId === undefined ? this.root('bar') : this.getFolder(input.parentId);
      const now = this.#ctx.now();
      const { id } = this.#db.run(
        `INSERT INTO bookmark_folders (profile_id, parent_id, kind, title, position, created_at, updated_at)
         VALUES ($profile, $parent, 'normal', $title, $position, $created, $now)`,
        {
          profile: this.#profile,
          parent: parent.id,
          title,
          position: this.#nextPosition(parent.id),
          created: input.createdAt === undefined ? now : check.integer(input.createdAt, 'Ngày tạo'),
          now,
        },
      );
      if (input.index !== undefined) this.#place({ type: 'folder', id }, parent.id, input.index);
      return this.getFolder(id);
    });
  }

  renameFolder(id: number, title: string): BookmarkFolder {
    this.#editableFolder(id);
    this.#db.run(
      `UPDATE bookmark_folders SET title = $title, updated_at = $now
       WHERE profile_id = $profile AND id = $id`,
      { profile: this.#profile, id, title: check.text(title, 'Tên thư mục'), now: this.#ctx.now() },
    );
    return this.getFolder(id);
  }

  /** Xóa một mục. Xóa thư mục là xóa cả nội dung bên trong. */
  delete(node: NodeRef): void {
    if (this.#type(node) === 'folder') {
      this.#editableFolder(node.id);
      this.#db.run('DELETE FROM bookmark_folders WHERE profile_id = $profile AND id = $id', {
        profile: this.#profile,
        id: node.id,
      });
    } else {
      this.get(node.id);
      this.#db.run('DELETE FROM bookmarks WHERE profile_id = $profile AND id = $id', {
        profile: this.#profile,
        id: node.id,
      });
    }
  }

  /**
   * Chuyển một mục sang thư mục khác, hoặc đổi chỗ trong cùng thư mục.
   * `index` là vị trí cuối cùng của mục sau khi chuyển; bỏ trống thì xếp cuối.
   */
  move(node: NodeRef, folderId: number, index?: number): void {
    this.#db.transaction(() => {
      const target = this.getFolder(folderId);
      if (this.#type(node) === 'folder') {
        this.#editableFolder(node.id);
        for (let at: BookmarkFolder | null = target; at; at = at.parentId === null ? null : this.getFolder(at.parentId)) {
          if (at.id === node.id) {
            throw new DataError('CONFLICT', 'Không thể chuyển thư mục vào chính nó hoặc thư mục con của nó.');
          }
        }
      } else {
        this.get(node.id);
      }
      this.#place(node, target.id, index);
    });
  }

  /** Sắp xếp một thư mục theo tên: thư mục con trước, dấu trang sau. */
  sortByTitle(folderId: number): void {
    const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
    this.#db.transaction(() => {
      const nodes = this.children(folderId).sort((a, b) =>
        a.type === b.type ? collator.compare(a.title, b.title) : a.type === 'folder' ? -1 : 1,
      );
      this.#writePositions(nodes);
    });
  }

  search(query: string, options: { limit?: number } = {}): Bookmark[] {
    const patterns = likePatterns(check.looseText(query));
    if (patterns.length === 0) return [];
    const clauses = patterns.map((_, i) => `AND search_text LIKE $p${i} ESCAPE '\\'`).join(' ');
    return this.#db
      .all<BookmarkRow>(
        `SELECT * FROM bookmarks WHERE profile_id = $profile ${clauses}
         ORDER BY title COLLATE NOCASE, id LIMIT $limit`,
        {
          profile: this.#profile,
          limit: check.limit(options.limit, 200, 1000),
          ...Object.fromEntries(patterns.map((pattern, i) => [`p${i}`, pattern])),
        },
      )
      .map(toBookmark);
  }

  searchFolders(query: string): BookmarkFolder[] {
    const words = normalizeForSearch(check.looseText(query)).split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    return this.#db
      .all<FolderRow>(
        `SELECT * FROM bookmark_folders WHERE profile_id = $profile AND kind = 'normal' ORDER BY title`,
        { profile: this.#profile },
      )
      .filter((row) => {
        const title = normalizeForSearch(row.title);
        return words.every((word) => title.includes(word));
      })
      .map(toFolder);
  }

  /** Để tô sáng nút dấu trang của trang đang mở. */
  findByUrl(address: string): Bookmark[] {
    let normalized: string;
    try {
      normalized = check.url(address);
    } catch {
      return []; // about:blank, trang New Tab...
    }
    return this.#db
      .all<BookmarkRow>('SELECT * FROM bookmarks WHERE profile_id = $profile AND url = $url ORDER BY id', {
        profile: this.#profile,
        url: normalized,
      })
      .map(toBookmark);
  }

  get #db(): Database {
    return this.#ctx.db;
  }

  get #profile(): string {
    return this.#ctx.profileId;
  }

  #type(node: NodeRef): NodeRef['type'] {
    return check.oneOf(node?.type, ['folder', 'bookmark'], 'Loại mục');
  }

  #editableFolder(id: number): void {
    if (this.getFolder(id).kind !== 'normal') {
      throw new DataError('CONFLICT', 'Không thể sửa, chuyển hoặc xóa thư mục gốc.');
    }
  }

  #nextPosition(folderId: number): number {
    return this.#db.get<{ next: number }>(
      `SELECT MAX(COALESCE((SELECT MAX(position) FROM bookmark_folders WHERE parent_id = $folder), -1),
                  COALESCE((SELECT MAX(position) FROM bookmarks WHERE folder_id = $folder), -1)) + 1 AS next`,
      { folder: folderId },
    )!.next;
  }

  #place(node: NodeRef, folderId: number, index?: number): void {
    const siblings: NodeRef[] = this.children(folderId).filter(
      (other) => other.type !== node.type || other.id !== node.id,
    );
    const at = index === undefined ? siblings.length : Math.min(check.integer(index, 'Vị trí'), siblings.length);
    siblings.splice(at, 0, node);
    const params = { profile: this.#profile, id: node.id, folder: folderId, now: this.#ctx.now() };
    this.#db.run(
      node.type === 'folder'
        ? `UPDATE bookmark_folders SET parent_id = $folder, updated_at = $now
           WHERE profile_id = $profile AND id = $id`
        : `UPDATE bookmarks SET folder_id = $folder, updated_at = $now
           WHERE profile_id = $profile AND id = $id`,
      params,
    );
    this.#writePositions(siblings);
  }

  #writePositions(nodes: NodeRef[]): void {
    nodes.forEach((node, position) => {
      this.#db.run(
        node.type === 'folder'
          ? 'UPDATE bookmark_folders SET position = $position WHERE id = $id'
          : 'UPDATE bookmarks SET position = $position WHERE id = $id',
        { id: node.id, position },
      );
    });
  }
}

function sortNodes(folders: FolderRow[], bookmarks: BookmarkRow[]): BookmarkNode[] {
  return [
    ...folders.map((row) => ({ position: row.position, node: toFolder(row) as BookmarkNode })),
    ...bookmarks.map((row) => ({ position: row.position, node: toBookmark(row) as BookmarkNode })),
  ]
    .sort((a, b) => a.position - b.position)
    .map((entry) => entry.node);
}
