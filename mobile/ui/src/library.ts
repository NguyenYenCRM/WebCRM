/** Cây dấu trang của bản điện thoại và sổ đồng bộ của nó. Chỉ là phép tính trên dữ liệu. */
import { parseBookmarkHtml } from '../../../electron/database/bookmark-html';
import type { SyncStore } from '../../../shared/sync/engine';
import { isRoot, merge, type Known, type LocalNode, type PushItem, type RemoteItem } from '../../../shared/sync/merge';
import { hostOf, isWeb, type Bookmark } from './model';

/** Một thư mục hoặc dấu trang. Thứ tự trong mảng là thứ tự hiển thị trong thư mục chứa nó. */
export interface Node {
  id: string;
  kind: 'folder' | 'bookmark';
  /** Mã thư mục chứa, hoặc 'bar' (thanh dấu trang), 'other' (dấu trang khác). */
  parent: string;
  title: string;
  /** Rỗng với thư mục. */
  url: string;
  created: number;
  edited: number;
}
interface Ledger { account: string; cursor: number; known: Known[] }
export interface Shelf { nodes: Node[]; sync: Ledger | null }
/** `others`: dấu trang của các tài khoản khác từng đăng nhập trên máy này, không hiện ra và không trộn vào nhau. */
export interface Library extends Shelf { others: Record<string, Shelf> }

export const EMPTY: Library = { nodes: [], sync: null, others: {} };
export const OTHER = 'Dấu trang khác';
const UNNAMED = 'Thư mục không tên';
const JOIN = ' / ';

/** crypto.randomUUID không có trên WebKit cũ và trên địa chỉ webcrm:// của iPhone. */
export function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 15) | 64;
  b[8] = (b[8]! & 63) | 128;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function pushTo<T>(lists: Map<string, T[]>, key: string, item: T): void {
  const list = lists.get(key);
  if (list) list.push(item);
  else lists.set(key, [item]);
}

/* ---- Xem ---- */

export interface Folder { id: string; /** "Cha / Con"; rỗng với thanh dấu trang. */ path: string }

/** Mọi thư mục, cha đứng trước con, kể cả hai thư mục gốc. */
export function foldersOf(nodes: readonly Node[]): Folder[] {
  const children = new Map<string, Node[]>();
  for (const n of nodes) if (n.kind === 'folder') pushTo(children, n.parent, n);
  const found: Folder[] = [];
  const walk = (id: string, path: string): void => {
    found.push({ id, path });
    for (const n of children.get(id) ?? []) walk(n.id, [path, n.title.trim() || UNNAMED].filter(Boolean).join(JOIN));
  };
  walk('bar', '');
  walk('other', OTHER);
  return found;
}

/** Từng thư mục một, theo đúng thứ tự hiển thị. */
export function bookmarksOf(nodes: readonly Node[]): Bookmark[] {
  const inside = new Map<string, Node[]>();
  for (const n of nodes) if (n.kind === 'bookmark') pushTo(inside, n.parent, n);
  return foldersOf(nodes).flatMap(({ id, path }) => (inside.get(id) ?? []).map((n) => ({ id: n.id, url: n.url, title: n.title.trim() || hostOf(n.url), folder: path })));
}

/* ---- Sửa ---- */

/** Thư mục có đường dẫn này; chưa có thì tạo. */
function place(nodes: Node[], path: string, now: number): { nodes: Node[]; id: string } {
  const exact = foldersOf(nodes).find((f) => f.path === path);
  if (exact) return { nodes, id: exact.id };
  let id = 'bar';
  const names = path.split(JOIN).map((n) => n.trim()).filter(Boolean);
  if (names[0] === OTHER) { id = 'other'; names.shift(); }
  const added = [...nodes];
  for (const title of names) {
    const old = added.find((n) => n.kind === 'folder' && n.parent === id && n.title.trim() === title);
    if (!old) added.push({ id: uuid(), kind: 'folder', parent: id, title, url: '', created: now, edited: now });
    id = old?.id ?? added.at(-1)!.id;
  }
  return { nodes: added, id };
}

export interface Link { title: string; url: string; folder: string }

export function addBookmark(nodes: Node[], { title, url, folder }: Link, now = Date.now()): Node[] {
  const at = place(nodes, folder, now);
  return [...at.nodes, { id: uuid(), kind: 'bookmark', parent: at.id, title, url, created: now, edited: now }];
}

export function updateBookmark(nodes: Node[], id: string, { title, url, folder }: Link, now = Date.now()): Node[] {
  const at = place(nodes, folder, now);
  const old = at.nodes.find((n) => n.id === id);
  if (!old || old.title === title && old.url === url && old.parent === at.id) return nodes;
  const changed = { ...old, title, url, parent: at.id, edited: now };
  // Sang thư mục khác thì nằm cuối thư mục đó.
  return old.parent === at.id ? at.nodes.map((n) => (n === old ? changed : n)) : [...at.nodes.filter((n) => n !== old), changed];
}

/** Xóa một mục, và mọi thứ bên trong nếu là thư mục. */
export function removeNode(nodes: Node[], id: string): Node[] {
  const gone = new Set([id]);
  for (let size = 0; size !== gone.size;) {
    size = gone.size;
    for (const n of nodes) if (gone.has(n.parent)) gone.add(n.id);
  }
  return nodes.filter((n) => !gone.has(n.id));
}

/* ---- Nhập, xuất: cùng định dạng HTML với bản máy tính và các trình duyệt khác ---- */

export function importBookmarks(html: string, existing: Node[], now = Date.now()): Node[] {
  const nodes = [...existing];
  const keyOf = (n: Pick<Node, 'kind' | 'parent' | 'title' | 'url'>): string => [n.kind, n.parent, n.kind === 'folder' ? n.title : n.url].join('\n');
  const seen = new Map(nodes.map((n) => [keyOf(n), n.id]));
  const put = (fields: Pick<Node, 'kind' | 'parent' | 'title' | 'url'>): string => {
    const old = seen.get(keyOf(fields));
    if (old) return old;
    const id = uuid();
    seen.set(keyOf(fields), id);
    nodes.push({ ...fields, id, created: now, edited: now });
    return id;
  };
  const walk = (items: ReturnType<typeof parseBookmarkHtml>, parent: string): void => {
    for (const item of items) {
      if (item.type === 'folder') walk(item.children, item.isToolbar ? 'bar' : put({ kind: 'folder', parent, title: item.title || UNNAMED, url: '' }));
      else if (isWeb(item.url)) {
        try {
          const url = new URL(item.url).href;
          put({ kind: 'bookmark', parent, title: (item.title || hostOf(url)).slice(0, 300), url });
        } catch { /* Địa chỉ viết sai thì bỏ qua. */ }
      }
    }
  };
  walk(parseBookmarkHtml(html), 'bar');
  return nodes;
}

const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function exportBookmarks(nodes: readonly Node[]): string {
  const list = (parent: string, indent: string): string[] => nodes.filter((n) => n.parent === parent).flatMap((n) => (n.kind === 'bookmark'
    ? [`${indent}<DT><A HREF="${escape(n.url)}">${escape(n.title)}</A>`]
    : [`${indent}<DT><H3>${escape(n.title)}</H3>`, `${indent}<DL><p>`, ...list(n.id, `${indent}    `), `${indent}</DL><p>`]));
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>', '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">', '<TITLE>Bookmarks</TITLE>', '<H1>Bookmarks</H1>', '<DL><p>',
    '    <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Thanh dấu trang</H3>', '    <DL><p>', ...list('bar', '        '), '    </DL><p>', ...list('other', '    '), '</DL><p>', ''
  ].join('\n');
}

/* ---- Đồng bộ ---- */

/** Gắn máy với một tài khoản. Dấu trang chưa thuộc ai thì vào tài khoản này; của tài khoản khác thì được cất riêng. */
export function link(library: Library, account: string): Library {
  const { nodes, sync, others } = library;
  if (sync?.account === account) return library;
  if (!sync) return { nodes, sync: { account, cursor: 0, known: [] }, others };
  const { [account]: mine, ...rest } = others;
  return { ...(mine ?? { nodes: [], sync: { account, cursor: 0, known: [] } }), others: { ...rest, [sync.account]: { nodes, sync } } };
}

/** Nơi lưu cho syncOnce. Chữ được giữ đúng từng ký tự như máy chủ gửi về, nên không cần ghi nhớ bản đã chuẩn hóa. */
export function syncStore(get: () => Library, set: (library: Library) => void, now: () => number = Date.now): SyncStore {
  const ledger = (): Ledger => get().sync!;
  return {
    cursor: () => ledger().cursor,
    merge(remote: RemoteItem[], cursor: number) {
      const before = get().nodes;
      const local = before.map((n): LocalNode => ({ key: n.id, kind: n.kind, parent: n.parent, title: n.title, url: n.url, icon: null, createdAt: n.created, editedAt: n.edited }));
      const { live, known, push } = merge({ local, known: ledger().known, remote, newId: uuid, now: now() });
      const keys = new Map(live.map((i) => [i.id, i.key ?? i.id]));
      const old = new Map(before.map((n) => [n.id, n]));
      const nodes = live.map((i): Node => {
        const id = keys.get(i.id)!;
        const parent = isRoot(i.parent) ? i.parent : keys.get(i.parent)!;
        const same = old.get(id);
        return same && same.parent === parent && same.title === i.title && same.url === i.url ? same
          : { id, kind: i.kind, parent, title: i.title, url: i.url, created: i.createdAt, edited: i.editedAt };
      });
      const changed = nodes.length !== before.length || sequence(nodes) !== sequence(before) || nodes.some((n) => old.get(n.id) !== n);
      set({ ...get(), nodes: changed ? nodes : before, sync: { ...ledger(), cursor, known: known.map((k) => ({ ...k, key: keys.get(k.id) ?? k.key, seen: null })) } });
      return { push, changed };
    },
    pushed(items: PushItem[], seq: number) {
      const sent = new Map(items.map((i) => [i.id, i]));
      const known = ledger().known.map((k): Known => {
        const item = sent.get(k.id);
        if (!item) return k;
        const { id: _id, icon, seq: _seq, ...content } = item;
        // Máy chủ giữ nguyên hình đã có khi máy này gửi lên mà không kèm hình.
        return { ...k, seq, base: { ...content, hasIcon: icon !== null || (k.base?.hasIcon ?? false) }, key: item.deleted ? null : k.key };
      });
      const { cursor } = ledger();
      set({ ...get(), sync: { ...ledger(), known, cursor: cursor === seq - 1 ? seq : cursor } });
    }
  };
}

/** Thứ tự các mục trong từng thư mục, bỏ qua cách các thư mục xen vào nhau trong mảng. */
function sequence(nodes: readonly Node[]): string {
  const lists = new Map<string, string[]>();
  for (const n of nodes) pushTo(lists, n.parent, n.id);
  return [...lists].sort(([a], [b]) => (a < b ? -1 : 1)).map(([parent, ids]) => `${parent}:${ids.join()}`).join(';');
}

/* ---- Đọc file đã lưu ---- */
type Raw = Record<string, unknown>;
const asObject = (value: unknown): Raw => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Raw : {});

function readShelf(value: unknown): Shelf {
  const raw = asObject(value);
  const all = (Array.isArray(raw['nodes']) ? raw['nodes'] : []).map(asObject);
  const nodes = all.filter((n) =>
    typeof n['id'] === 'string' && typeof n['parent'] === 'string' && typeof n['title'] === 'string' && typeof n['url'] === 'string' &&
    typeof n['created'] === 'number' && typeof n['edited'] === 'number' && (n['kind'] === 'folder' || n['kind'] === 'bookmark' && isWeb(n['url'] as string))) as unknown as Node[];
  const sync = asObject(raw['sync']);
  const ids = new Set(['bar', 'other', ...nodes.filter((n) => n.kind === 'folder').map((n) => n.id)]);
  const whole = nodes.length === all.length && nodes.every((n) => ids.has(n.parent));
  // Có mục hỏng thì bỏ sổ đồng bộ và gộp lại từ đầu, nếu không mục bị mất ở đây sẽ bị coi là người dùng đã xóa.
  const ok = whole && typeof sync['account'] === 'string' && Number.isSafeInteger(sync['cursor']) && Array.isArray(sync['known']);
  return { nodes: whole ? nodes : nodes.map((n) => (ids.has(n.parent) ? n : { ...n, parent: 'other' })), sync: ok ? sync as unknown as Ledger : null };
}

/** `old`: dấu trang của bản 0.10 trở về trước, khi mỗi dấu trang chỉ ghi tên thư mục. null khi file không có hoặc hỏng. */
export function readLibrary(json: string | null, old: readonly Bookmark[]): Library {
  try {
    if (json) {
      const raw = asObject(JSON.parse(json));
      return { ...readShelf(raw), others: Object.fromEntries(Object.entries(asObject(raw['others'])).map(([k, v]) => [k, readShelf(v)])) };
    }
  } catch { /* File hỏng: dùng dấu trang của bản cũ nếu còn. */ }
  return { ...EMPTY, nodes: old.reduce((nodes, b) => addBookmark(nodes, b), [] as Node[]) };
}
