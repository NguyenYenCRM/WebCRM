import { basename } from 'node:path';
import type { Params } from '../db';
import { DataError } from '../errors';
import type { ProfileContext } from '../profile-context';
import * as check from '../validate';

export const DOWNLOAD_STATES = ['progressing', 'paused', 'completed', 'cancelled', 'interrupted'] as const;
export type DownloadState = (typeof DOWNLOAD_STATES)[number];

export interface DownloadRecord {
  id: number;
  url: string;
  urlChain: string[];
  fileName: string;
  /** Rỗng khi người dùng chưa chọn chỗ lưu. */
  savePath: string;
  mimeType: string;
  /** 0 khi máy chủ không cho biết dung lượng. */
  totalBytes: number;
  receivedBytes: number;
  state: DownloadState;
  etag: string;
  lastModified: string;
  startedAt: number;
  finishedAt: number | null;
}

export type NewDownload = Omit<DownloadRecord, 'id' | 'finishedAt'>;
export type DownloadChanges = Partial<
  Pick<DownloadRecord, 'savePath' | 'totalBytes' | 'receivedBytes' | 'state'>
>;

interface Row {
  id: number;
  url: string;
  url_chain: string;
  file_name: string;
  save_path: string;
  mime_type: string;
  total_bytes: number;
  received_bytes: number;
  state: DownloadState;
  etag: string;
  last_modified: string;
  started_at: number;
  finished_at: number | null;
}

const toRecord = (row: Row): DownloadRecord => ({
  id: row.id,
  url: row.url,
  urlChain: JSON.parse(row.url_chain),
  fileName: row.file_name,
  savePath: row.save_path,
  mimeType: row.mime_type,
  totalBytes: row.total_bytes,
  receivedBytes: row.received_bytes,
  state: row.state,
  etag: row.etag,
  lastModified: row.last_modified,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
});

const isActive = (state: DownloadState) => state === 'progressing' || state === 'paused';

/** Trang có thể tải file từ data: hoặc blob:. Không chép nội dung data: vào cơ sở dữ liệu. */
function downloadUrl(value: unknown): string {
  const raw = check.text(value, 'Địa chỉ tải', Number.MAX_SAFE_INTEGER);
  if (/^data:/i.test(raw)) return `${raw.slice(0, raw.indexOf(',')).slice(0, 200)},`;
  return check.url(raw, 'Địa chỉ tải', ['http:', 'https:', 'ftp:', 'file:', 'blob:', 'filesystem:']);
}

export class DownloadsRepository {
  readonly #ctx: ProfileContext;

  constructor(ctx: ProfileContext) {
    this.#ctx = ctx;
  }

  add(input: NewDownload): DownloadRecord {
    const { id } = this.#ctx.db.run(
      `INSERT INTO downloads (profile_id, url, url_chain, file_name, save_path, mime_type, total_bytes,
                              received_bytes, state, etag, last_modified, started_at, finished_at)
       VALUES ($profile, $url, $chain, $name, $path, $mime, $total, $received, $state, $etag, $modified,
               $started, NULL)`,
      {
        profile: this.#ctx.profileId,
        url: downloadUrl(input.url),
        chain: JSON.stringify(input.urlChain.map(downloadUrl)),
        name: check.text(input.fileName, 'Tên file', 1000),
        path: check.looseText(input.savePath, 10_000),
        mime: check.looseText(input.mimeType, 200),
        total: check.integer(input.totalBytes, 'Dung lượng'),
        received: check.integer(input.receivedBytes, 'Đã tải'),
        state: check.oneOf(input.state, DOWNLOAD_STATES, 'Trạng thái'),
        etag: check.looseText(input.etag, 1000),
        modified: check.looseText(input.lastModified, 200),
        started: check.integer(input.startedAt, 'Bắt đầu'),
      },
    );
    return this.get(id);
  }

  get(id: number): DownloadRecord {
    const row = this.#ctx.db.get<Row>('SELECT * FROM downloads WHERE profile_id = $profile AND id = $id', {
      profile: this.#ctx.profileId,
      id: check.integer(id, 'Mã tải xuống'),
    });
    if (!row) throw new DataError('NOT_FOUND', 'Không tìm thấy mục tải xuống.');
    return toRecord(row);
  }

  update(id: number, changes: DownloadChanges): DownloadRecord {
    const next = { ...this.get(id), ...changes };
    check.oneOf(next.state, DOWNLOAD_STATES, 'Trạng thái');
    this.#ctx.db.run(
      `UPDATE downloads SET save_path = $path, file_name = $name, total_bytes = $total,
              received_bytes = $received, state = $state, finished_at = $finished
       WHERE profile_id = $profile AND id = $id`,
      {
        profile: this.#ctx.profileId,
        id,
        path: next.savePath,
        // Người dùng có thể đổi tên trong hộp thoại lưu.
        name: next.savePath ? basename(next.savePath) : next.fileName,
        total: check.integer(next.totalBytes, 'Dung lượng'),
        received: check.integer(next.receivedBytes, 'Đã tải'),
        state: next.state,
        finished: isActive(next.state) ? null : (next.finishedAt ?? this.#ctx.now()),
      },
    );
    return this.get(id);
  }

  /** Mới nhất trước. */
  list(options: { text?: string; limit?: number } = {}): DownloadRecord[] {
    const text = check.looseText(options.text).toLowerCase();
    const params: Params = {
      profile: this.#ctx.profileId,
      limit: text ? 10_000 : check.limit(options.limit, 200, 1000),
    };
    const rows = this.#ctx.db.all<Row>(
      `SELECT * FROM downloads WHERE profile_id = $profile ORDER BY started_at DESC, id DESC LIMIT $limit`,
      params,
    );
    return rows
      .filter((row) => !text || row.file_name.toLowerCase().includes(text) || row.url.toLowerCase().includes(text))
      .slice(0, check.limit(options.limit, 200, 1000))
      .map(toRecord);
  }

  /** Chỉ xóa khỏi danh sách; file trên máy vẫn còn. */
  remove(id: number): void {
    if (isActive(this.get(id).state)) {
      throw new DataError('CONFLICT', 'Hãy hủy tải trước khi xóa khỏi danh sách.');
    }
    this.discard(id);
  }

  /** Xóa mọi mục không còn đang tải. */
  clearFinished(): number {
    const { changes } = this.#ctx.db.run(
      `DELETE FROM downloads WHERE profile_id = $profile AND state NOT IN ('progressing', 'paused')`,
      { profile: this.#ctx.profileId },
    );
    if (changes > 0) this.#ctx.db.flushDeleted();
    return changes;
  }

  /** Bỏ dòng này bất kể trạng thái, ví dụ khi người dùng đóng hộp thoại chọn chỗ lưu. */
  discard(id: number): void {
    this.#ctx.db.run('DELETE FROM downloads WHERE profile_id = $profile AND id = $id', {
      profile: this.#ctx.profileId,
      id,
    });
  }

  /** Khi khởi động: mục còn ghi "đang tải" là do lần chạy trước tắt ngang. */
  markStaleAsInterrupted(): number {
    return this.#ctx.db.run(
      `UPDATE downloads SET state = 'interrupted', finished_at = $now
       WHERE profile_id = $profile AND state IN ('progressing', 'paused')`,
      { profile: this.#ctx.profileId, now: this.#ctx.now() },
    ).changes;
  }
}
