/** Một lượt đồng bộ: lấy về, gộp, gửi lên. Nơi lưu và máy chủ được đưa vào từ ngoài. */
import type { PushItem, RemoteItem } from './merge';

export interface SyncServer {
  /** Các mục ghi sau `after`, xếp theo seq rồi tới mã. */
  pull(after: { seq: number; id: string | null }, limit: number): Promise<RemoteItem[]>;
  /** Ghi các mục có `seq` còn đúng; mục đã bị máy khác ghi trước thì nằm trong `conflicts`. */
  push(items: PushItem[]): Promise<{ seq: number; conflicts: string[] }>;
}
export interface SyncStore {
  cursor(): number;
  /** Gộp và ghi vào máy trong một giao dịch, trả về những mục phải gửi lên. */
  merge(remote: RemoteItem[], cursor: number): { push: PushItem[]; changed: boolean };
  /** Máy chủ đã nhận các mục này. */
  pushed(items: PushItem[], seq: number): void;
}

const PAGE = 500;
const BATCH_ITEMS = 500;
const BATCH_CHARS = 1_000_000;
const ATTEMPTS = 5;

export class SyncBusyError extends Error {}

export async function syncOnce(store: SyncStore, server: SyncServer, onLocalChange: () => void = () => undefined): Promise<void> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const start = store.cursor();
    const rows: RemoteItem[] = [];
    let after: { seq: number; id: string | null } = { seq: start, id: null };
    for (;;) {
      const page = await server.pull(after, PAGE);
      rows.push(...page);
      const last = page.at(-1);
      // Hỏi tới khi hết hẳn: máy chủ có thể tự giới hạn mỗi trang ít hơn PAGE.
      if (!last) break;
      after = { seq: last.seq, id: last.id };
    }
    // Một mục có thể đổi giữa hai trang: chỉ giữ bản mới nhất.
    const latest = new Map(rows.map((r) => [r.id, r]));
    const { push, changed } = store.merge([...latest.values()], after.seq);
    if (changed) onLocalChange();

    let conflicted = false;
    for (const batch of batches(push)) {
      const { seq, conflicts } = await server.push(batch);
      const refused = new Set(conflicts);
      store.pushed(batch.filter((i) => !refused.has(i.id)), seq);
      if (refused.size) {
        conflicted = true;
        break;
      }
    }
    if (!conflicted) return;
  }
  throw new SyncBusyError('Các máy khác đang đồng bộ cùng lúc.');
}

function* batches(items: PushItem[]): Generator<PushItem[]> {
  let batch: PushItem[] = [];
  let size = 0;
  for (const item of items) {
    const length = item.title.length + item.url.length + (item.icon?.length ?? 0) + 300;
    if (batch.length && (batch.length >= BATCH_ITEMS || size + length > BATCH_CHARS)) {
      yield batch;
      batch = [];
      size = 0;
    }
    batch.push(item);
    size += length;
  }
  if (batch.length) yield batch;
}
