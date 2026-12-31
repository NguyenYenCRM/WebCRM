/**
 * Gộp dấu trang của máy này với tài khoản. Chỉ là phép tính trên dữ liệu, không biết tới Electron hay SQLite,
 * nên bản điện thoại dùng lại được.
 *
 * Mỗi mục được so ba bên: trên máy, trên máy chủ, và bản mà hai bên từng khớp nhau (`base`).
 *  - Tên, địa chỉ và chỗ nằm gộp riêng: máy này đổi tên, máy kia chuyển thư mục thì giữ cả hai.
 *  - Hai máy cùng đổi một thứ: lần sửa sau thắng.
 *  - Một máy xóa, máy kia sửa: giữ lại mục đã sửa.
 *  - Thư mục bị xóa mà máy khác vừa thêm mục vào: thư mục được dựng lại để không mất mục nào.
 */
import { assignRanks, compareRanked } from './rank';

export type Kind = 'folder' | 'bookmark';
/** Mã cố định của hai thư mục gốc. */
export const ROOTS = ['bar', 'other'] as const;
export const isRoot = (id: string): boolean => id === 'bar' || id === 'other';

interface Content {
  kind: Kind;
  /** Mã của thư mục chứa mục này, hoặc 'bar', 'other'. */
  parent: string;
  title: string;
  /** Rỗng với thư mục. */
  url: string;
  rank: string;
  deleted: boolean;
  createdAt: number;
  editedAt: number;
}
/** Bản đã biết của máy chủ. */
export interface Base extends Content {
  hasIcon: boolean;
}
/** Một dòng trên máy chủ. `seq` tăng dần theo từng lần ghi của tài khoản. */
export interface RemoteItem extends Content {
  id: string;
  icon: string | null;
  seq: number;
}
/** Một mục trên máy, theo thứ tự hiển thị trong thư mục của nó. */
export interface LocalNode {
  /** Mã riêng của máy này. */
  key: string;
  kind: Kind;
  /** `key` của thư mục chứa, hoặc 'bar', 'other'. */
  parent: string;
  title: string;
  url: string;
  icon: string | null;
  createdAt: number;
  editedAt: number;
}
/** Sổ ghi nhớ: mục nào trên máy ứng với mục nào trên máy chủ. */
export interface Known {
  id: string;
  key: string | null;
  seq: number;
  base: Base | null;
  /** Tên và địa chỉ đúng như máy này đã lưu, vì mỗi máy có thể chuẩn hóa hơi khác nhau. */
  seen: { title: string; url: string } | null;
}
export interface LiveItem extends Content {
  id: string;
  /** null: mục chưa có trên máy này. */
  key: string | null;
  icon: string | null;
}
export interface PushItem extends RemoteItem {}

export interface MergeResult {
  /** Mọi mục phải có trên máy, thư mục trước nội dung của nó, đúng thứ tự hiển thị. */
  live: LiveItem[];
  known: Known[];
  /** Những mục phải gửi lên; `seq` là bản mà máy này đã dựa vào, 0 khi máy chủ chưa có. */
  push: PushItem[];
}

interface Side extends Content {
  icon: string | null;
}
interface Server extends Base {
  icon: string | null;
  seq: number;
}
interface Mine extends Side {
  key: string;
  adopted: boolean;
}

const RECOVERED = 'Thư mục được khôi phục';

export function merge(input: {
  local: readonly LocalNode[]; known: readonly Known[]; remote: readonly RemoteItem[]; newId: () => string; now: number;
}): MergeResult {
  const known = new Map(input.known.map((k) => [k.id, k]));
  const server = new Map<string, Server>();
  for (const { id, base, seq } of input.known) if (base) server.set(id, { ...base, icon: null, seq });
  const fresh = input.remote.filter((r) => r.seq > (known.get(r.id)?.seq ?? 0));
  for (const { id, ...row } of fresh) server.set(id, { ...row, hasIcon: row.icon !== null });

  const mine = readLocal(input.local, known, fresh, input.newId);

  const merged = new Map<string, Side>();
  for (const id of new Set([...server.keys(), ...mine.keys()])) {
    merged.set(id, resolve(mine.get(id), known.get(id), server.get(id)));
  }
  repairTree(merged, mine, server, input.now);

  const result: MergeResult = { live: [], known: [], push: [] };
  const tombstones: PushItem[] = [];
  const children = Map.groupBy([...merged].filter(([, m]) => !m.deleted).map(([id, m]) => ({ id, ...m })), (m) => m.parent);
  const queue: string[] = [...ROOTS];
  for (const parent of queue) {
    for (const item of (children.get(parent) ?? []).sort(compareRanked)) {
      if (item.kind === 'folder') queue.push(item.id);
      const key = mine.get(item.id)?.key ?? null;
      result.live.push({ ...item, key });
      const current = server.get(item.id);
      if (!current || !sameContent(item, current) || (item.icon && !current.hasIcon)) {
        result.push.push({ ...item, seq: current?.seq ?? 0 });
      }
    }
  }
  for (const [id, item] of merged) {
    const current = server.get(id);
    if (!item.deleted || !current || current.deleted) continue;
    // Mục đã xóa không giữ lại tên và địa chỉ trên máy chủ; tên thư mục thì cần khi phải dựng lại.
    const kept = item.kind === 'folder' ? { title: item.title } : { title: '', url: '' };
    tombstones.push({ ...item, ...kept, id, icon: null, seq: current.seq });
  }
  // Xóa từ trong ra ngoài, sau khi đã gửi mọi mục còn dùng: đứt mạng giữa chừng thì cây vẫn hợp lệ.
  const depth = (id: string): number => {
    let n = 0;
    for (let at = server.get(id); at && n < 1000; at = server.get(at.parent)) n++;
    return n;
  };
  const depths = new Map(tombstones.map((t) => [t.id, t.kind === 'bookmark' ? Infinity : depth(t.id)]));
  result.push.push(...tombstones.sort((a, b) => (depths.get(a.id) === depths.get(b.id) ? 0 : depths.get(b.id)! - depths.get(a.id)!)));

  for (const [id, item] of merged) {
    const current = server.get(id);
    if (item.deleted && !current) continue;
    const old = known.get(id);
    let base: Base | null = null;
    if (current) {
      const { icon: _icon, seq: _seq, ...rest } = current;
      base = rest;
    }
    result.known.push({
      id, base, seq: current?.seq ?? 0,
      // Còn giữ mã cũ khi việc xóa chưa gửi xong, để lần sau vẫn biết là đã xóa.
      key: item.deleted ? (current!.deleted ? null : old?.key ?? null) : mine.get(id)?.key ?? null,
      seen: old?.seen ?? null
    });
  }
  return result;
}

function sameContent(a: Content, b: Content): boolean {
  return a.deleted === b.deleted && a.parent === b.parent && a.title === b.title && a.url === b.url && a.rank === b.rank;
}

/** Đọc cây trên máy theo mã chung, tính rank theo thứ tự đang thấy. */
function readLocal(nodes: readonly LocalNode[], known: Map<string, Known>, fresh: readonly RemoteItem[], newId: () => string): Map<string, Mine> {
  const byKey = new Map([...known.values()].filter((k) => k.key !== null).map((k) => [k.key!, k]));
  const children = Map.groupBy(nodes, (n) => n.parent);
  const arrivals = Map.groupBy(fresh.filter((r) => !r.deleted), (r) => r.parent);
  const mine = new Map<string, Mine>();
  const queue: { key: string; id: string }[] = ROOTS.map((root) => ({ key: root, id: root }));
  const signature = (n: { kind: Kind; title: string; url: string }): string => `${n.kind}\n${n.kind === 'folder' ? n.title : n.url}`;

  for (const parent of queue) {
    const arrived = arrivals.get(parent.id) ?? [];
    // Mục chưa từng đồng bộ mà tài khoản đã có sẵn ở cùng thư mục thì coi là một, không tạo bản trùng.
    const twins = Map.groupBy(arrived.filter((r) => !known.has(r.id)), signature);
    const ordered: { id: string; rank: string | null }[] = [];
    for (const node of children.get(parent.key) ?? []) {
      const record = byKey.get(node.key);
      const twin = record ? undefined : twins.get(signature(node))?.shift();
      const id = record?.id ?? twin?.id ?? newId();
      const base = record?.base;
      const seen = record?.seen;
      mine.set(id, {
        key: node.key, adopted: twin !== undefined, kind: node.kind, parent: parent.id, deleted: false, rank: '',
        title: base && seen?.title === node.title ? base.title : node.title,
        url: base && seen?.url === node.url ? base.url : node.url,
        icon: node.icon, createdAt: node.createdAt, editedAt: node.editedAt
      });
      if (!twin) ordered.push({ id, rank: base && !base.deleted && base.parent === parent.id ? base.rank : null });
      if (node.kind === 'folder') queue.push({ key: node.key, id });
    }
    let floor: string | null = null;
    for (const { rank } of arrived) if (floor === null || rank > floor) floor = rank;
    for (const [id, rank] of assignRanks(ordered, floor)) mine.get(id)!.rank = rank;
  }
  return mine;
}

/** Gộp một mục. Luôn có ít nhất một trong hai phía. */
function resolve(local: Mine | undefined, known: Known | undefined, remote: Server | undefined): Side {
  const base = known?.base ?? null;
  if (!remote) return local!;
  if (!local) {
    const deletedHere = known !== undefined && known.key !== null;
    if (!deletedHere || remote.deleted) return remote;
    return base && editedSince(base, remote) ? remote : { ...remote, deleted: true };
  }
  if (local.adopted) return { ...remote, icon: remote.icon ?? local.icon };
  if (remote.deleted) return base && !base.deleted && !editedSince(base, local) ? remote : local;

  const localWins = (mineValue: string, theirs: string): boolean =>
    local.editedAt !== remote.editedAt ? local.editedAt > remote.editedAt : mineValue > theirs;
  const choose = (field: 'title' | 'url'): string => {
    if (local[field] === base?.[field]) return remote[field];
    if (remote[field] === base?.[field]) return local[field];
    return localWins(local[field], remote[field]) ? local[field] : remote[field];
  };
  return {
    ...remote, title: choose('title'), url: choose('url'), ...choosePlace(local, base, remote, localWins),
    icon: remote.icon ?? local.icon, editedAt: Math.max(local.editedAt, remote.editedAt)
  };
}

function choosePlace(local: Side, base: Base | null, remote: Side, localWins: (a: string, b: string) => boolean): { parent: string; rank: string } {
  const mine = { parent: local.parent, rank: local.rank };
  const theirs = { parent: remote.parent, rank: remote.rank };
  const same = (a: { parent: string; rank: string }, b: { parent: string; rank: string } | null): boolean => b !== null && a.parent === b.parent && a.rank === b.rank;
  if (same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  // Chuyển thư mục là chủ ý rõ hơn đổi thứ tự.
  const moved = base !== null && mine.parent !== base.parent;
  const theyMoved = base !== null && theirs.parent !== base.parent;
  if (moved !== theyMoved) return moved ? mine : theirs;
  return localWins(`${mine.parent}\n${mine.rank}`, `${theirs.parent}\n${theirs.rank}`) ? mine : theirs;
}

/** Đổi tên, địa chỉ hay thư mục; chỉ đổi thứ tự thì chưa đủ để giữ lại một mục đã bị xóa. */
function editedSince(base: Content, now: Content): boolean {
  return now.title !== base.title || now.url !== base.url || now.parent !== base.parent;
}

/** Mọi mục còn dùng phải nằm trong thư mục còn dùng, và không có vòng lặp. */
function repairTree(merged: Map<string, Side>, mine: Map<string, Mine>, server: Map<string, Server>, now: number): void {
  const queue = [...merged].filter(([, item]) => !item.deleted).map(([id]) => id);
  for (const id of queue) {
    const item = merged.get(id)!;
    if (isRoot(item.parent)) continue;
    const parent = merged.get(item.parent);
    if (!parent || parent.kind !== 'folder') {
      merged.set(id, { ...item, parent: 'other', editedAt: now });
    } else if (parent.deleted) {
      const source = mine.get(item.parent) ?? server.get(item.parent)!;
      merged.set(item.parent, { ...source, title: source.title || RECOVERED, deleted: false, editedAt: now });
      queue.push(item.parent);
    }
  }
  const safe = new Set<string>(ROOTS);
  for (const start of merged.keys()) {
    if (merged.get(start)!.deleted) continue;
    const path: string[] = [];
    let at = start;
    while (!safe.has(at) && !path.includes(at)) {
      path.push(at);
      at = merged.get(at)!.parent;
    }
    if (!safe.has(at)) {
      // Hai máy cùng chuyển hai thư mục vào nhau. Máy nào cũng chọn cùng một mục để gỡ ra.
      const first = path.slice(path.indexOf(at)).sort()[0]!;
      merged.set(first, { ...merged.get(first)!, parent: 'other', editedAt: now });
    }
    for (const id of path) safe.add(id);
  }
}
