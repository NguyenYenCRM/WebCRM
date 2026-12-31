import { copyFileSync, existsSync, linkSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { shell, type DownloadItem, type Session } from 'electron';
import { DataError, type DownloadRecord, type DownloadState, type ProfileStore } from '../database';

export interface DownloadView extends DownloadRecord {
  /** Byte mỗi giây, do Chromium đo; 0 khi không đang tải. */
  bytesPerSecond: number;
  canResume: boolean;
}

export interface DownloadTrackerOptions {
  session: Session;
  store: ProfileStore;
  /** Thường là app.getPath('downloads'); dùng khi người dùng chưa chọn thư mục. */
  defaultDirectory: string;
  onChange: (download: DownloadView) => void;
  onRemove?: (id: number) => void;
}

/** Nối sự kiện tải xuống thật của Electron Session với bảng downloads. Mỗi hồ sơ một bộ. */
export class DownloadTracker {
  readonly #options: DownloadTrackerOptions;
  readonly #live = new Map<number, DownloadItem>();
  /** Đường dẫn → mã, cho các mục đang được nối lại sau khi khởi động lại ứng dụng. */
  readonly #resuming = new Map<string, number>();
  readonly #onWillDownload = (_event: unknown, item: DownloadItem) => this.#start(item);

  constructor(options: DownloadTrackerOptions) {
    if (options.session.isPersistent() === options.store.isPrivate) {
      throw new Error('Session và kho dữ liệu phải cùng là ẩn danh hoặc cùng là thường.');
    }
    this.#options = options;
    options.session.on('will-download', this.#onWillDownload);
  }

  list(query?: { text?: string; limit?: number }): DownloadView[] {
    return this.#downloads.list(query).map((record) => this.#view(record));
  }

  pause(id: number): void {
    const item = this.#live.get(id);
    if (!item) throw new DataError('CONFLICT', 'Mục này không đang tải.');
    item.pause();
    this.#sync(id, item);
  }

  /** Tiếp tục mục đang tạm dừng, hoặc mục bị gián đoạn, kể cả từ lần chạy trước. */
  resume(id: number): void {
    const item = this.#live.get(id);
    if (item) {
      item.resume();
      this.#sync(id, item);
      return;
    }
    const record = this.#downloads.get(id);
    if (record.state !== 'interrupted') throw new DataError('CONFLICT', 'Mục này không tiếp tục được.');
    const partial = restorePartial(record.savePath) ? fileSize(record.savePath) : 0;
    // Không đủ thông tin để tải nối (hoặc file trên máy không khớp) thì tải lại từ đầu.
    if (partial === 0 || partial >= record.totalBytes || !(record.etag || record.lastModified)) {
      this.retry(id);
      return;
    }
    this.#resuming.set(record.savePath, id);
    this.#options.session.createInterruptedDownload({
      path: record.savePath,
      urlChain: record.urlChain,
      mimeType: record.mimeType,
      offset: partial,
      length: record.totalBytes,
      lastModified: record.lastModified,
      eTag: record.etag,
      startTime: record.startedAt / 1000,
    });
  }

  /** Tải lại từ đầu; mục cũ được thay bằng mục mới. */
  retry(id: number): void {
    const record = this.#downloads.get(id);
    if (this.#live.has(id) || record.state === 'completed') {
      throw new DataError('CONFLICT', 'Mục này không cần tải lại.');
    }
    if (!/^(https?|ftp):/.test(record.url)) {
      throw new DataError('CONFLICT', 'Hãy tải lại file này từ trang web.');
    }
    removePartial(record);
    this.#remove(id);
    this.#options.session.downloadURL(record.url);
  }

  cancel(id: number): void {
    const item = this.#live.get(id);
    if (item) item.cancel(); // 'done' cập nhật cơ sở dữ liệu
    else if (this.#downloads.get(id).state === 'interrupted') {
      removePartial(this.#downloads.get(id));
      this.#options.onChange(this.#view(this.#downloads.update(id, { state: 'cancelled' })));
    }
  }

  /** Chỉ xóa khỏi danh sách; file đã tải xong vẫn còn trên máy. */
  remove(id: number): void {
    removePartial(this.#downloads.get(id));
    this.#downloads.remove(id);
    this.#options.onRemove?.(id);
  }

  /** Dọn danh sách, trừ những mục đang tải. */
  clearFinished(): void {
    for (const record of this.#downloads.list({ limit: 1000 })) {
      if (!this.#live.has(record.id)) this.remove(record.id);
    }
  }

  async openFile(id: number): Promise<void> {
    const error = await shell.openPath(this.#finishedPath(id));
    if (error) throw new DataError('UNKNOWN', `Không mở được file: ${error}`);
  }

  showInFolder(id: number): void {
    shell.showItemInFolder(this.#finishedPath(id));
  }

  /**
   * Gọi trong 'before-quit': ghi lại tiến độ để lần sau tiếp tục được.
   * Với phiên ẩn danh thì hủy các mục đang tải, vì không còn gì ghi nhớ chúng.
   */
  dispose(): void {
    this.#options.session.off('will-download', this.#onWillDownload);
    const items = [...this.#live];
    this.#live.clear(); // Từ đây các sự kiện của item không còn cập nhật cơ sở dữ liệu.
    for (const [id, item] of items) {
      if (this.#options.store.isPrivate) {
        item.cancel();
        continue;
      }
      item.pause();
      keepPartial(item.getSavePath());
      this.#downloads.update(id, {
        state: 'interrupted',
        receivedBytes: item.getReceivedBytes(),
        savePath: item.getSavePath(),
      });
    }
  }

  get #downloads() {
    return this.#options.store.downloads;
  }

  #start(item: DownloadItem): void {
    const resumedPath = item.getSavePath();
    const resumedId = this.#resuming.get(resumedPath);
    let id: number;
    if (resumedId !== undefined) {
      this.#resuming.delete(resumedPath);
      id = resumedId;
    } else {
      this.#chooseDestination(item);
      id = this.#downloads.add({
        url: item.getURL(),
        urlChain: item.getURLChain(),
        fileName: basename(item.getSavePath()) || item.getFilename() || 'download',
        savePath: item.getSavePath(),
        mimeType: item.getMimeType(),
        totalBytes: item.getTotalBytes(),
        receivedBytes: item.getReceivedBytes(),
        state: 'progressing',
        etag: item.getETag(),
        lastModified: item.getLastModifiedTime(),
        startedAt: Math.round(item.getStartTime() * 1000),
      }).id;
    }

    this.#live.set(id, item);
    item.on('updated', () => this.#sync(id, item));
    item.once('done', (_event, state) => this.#finish(id, item, state));
    if (resumedId !== undefined) item.resume();
    this.#sync(id, item);
  }

  #chooseDestination(item: DownloadItem): void {
    const { store, defaultDirectory } = this.#options;
    let directory = store.settings.get('downloads.directory') ?? defaultDirectory;
    try {
      mkdirSync(directory, { recursive: true });
    } catch {
      directory = defaultDirectory; // Thư mục đã chọn không còn dùng được, ví dụ ổ USB đã rút.
    }
    const path = this.#freePath(directory, basename(item.getFilename()) || 'download');
    // Không gọi setSavePath thì Electron tự hiện hộp thoại chọn chỗ lưu.
    if (store.settings.get('downloads.askBeforeSave')) item.setSaveDialogOptions({ defaultPath: path });
    else item.setSavePath(path);
  }

  /** "báo cáo.pdf" đã có thì dùng "báo cáo (1).pdf"; không ghi đè file của người dùng. */
  #freePath(directory: string, fileName: string): string {
    const extension = extname(fileName);
    const stem = basename(fileName, extension);
    const taken = new Set([...this.#live.values()].map((item) => item.getSavePath()));
    for (let n = 0; ; n += 1) {
      const path = join(directory, n === 0 ? fileName : `${stem} (${n})${extension}`);
      if (!taken.has(path) && !existsSync(path)) return path;
    }
  }

  #sync(id: number, item: DownloadItem): void {
    if (this.#live.get(id) !== item) return;
    const raw = item.getState();
    const state: DownloadState = raw === 'progressing' && item.isPaused() ? 'paused' : raw;
    this.#apply(id, item, state);
  }

  #finish(id: number, item: DownloadItem, state: 'completed' | 'cancelled' | 'interrupted'): void {
    if (this.#live.get(id) !== item) return;
    if (state === 'cancelled' && !item.getSavePath()) {
      // Người dùng đóng hộp thoại chọn chỗ lưu: coi như chưa từng tải.
      this.#live.delete(id);
      this.#remove(id);
      return;
    }
    this.#apply(id, item, state);
    this.#live.delete(id);
    this.#options.onChange(this.#view(this.#downloads.get(id)));
  }

  #apply(id: number, item: DownloadItem, state: DownloadState): void {
    const record = this.#downloads.update(id, {
      state,
      receivedBytes: item.getReceivedBytes(),
      totalBytes: item.getTotalBytes(),
      savePath: item.getSavePath(),
    });
    this.#options.onChange(this.#view(record));
  }

  #remove(id: number): void {
    this.#downloads.discard(id);
    this.#options.onRemove?.(id);
  }

  #view(record: DownloadRecord): DownloadView {
    const item = this.#live.get(record.id);
    return {
      ...record,
      bytesPerSecond: item && record.state === 'progressing' ? item.getCurrentBytesPerSecond() : 0,
      canResume: item ? item.isPaused() || item.canResume() : record.state === 'interrupted',
    };
  }

  #finishedPath(id: number): string {
    const record = this.#downloads.get(id);
    if (record.state !== 'completed') throw new DataError('CONFLICT', 'File chưa tải xong.');
    if (!existsSync(record.savePath)) throw new DataError('NOT_FOUND', 'File đã bị xóa hoặc chuyển đi.');
    return record.savePath;
  }
}

function fileSize(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

/**
 * Khi thoát, Chromium xóa file đang tải dở. Giữ phần đã tải dưới một tên khác,
 * bằng liên kết cứng nếu ổ đĩa hỗ trợ (tức thì), nếu không thì chép.
 */
const partialPath = (savePath: string) => `${savePath}.webcrm-part`;

function keepPartial(savePath: string): void {
  if (fileSize(savePath) === 0) return;
  try {
    rmSync(partialPath(savePath), { force: true });
    try {
      linkSync(savePath, partialPath(savePath));
    } catch {
      copyFileSync(savePath, partialPath(savePath));
    }
  } catch (error) {
    console.error('[webcrm-data] Không giữ được file tải dở:', error);
  }
}

/** Trả về false nếu tên file đã bị một file khác chiếm mất: không được ghi nối vào file đó. */
function restorePartial(savePath: string): boolean {
  const partial = partialPath(savePath);
  if (!existsSync(partial)) return true; // Tắt ngang: file dở vẫn nằm ở tên gốc.
  if (existsSync(savePath)) return false;
  renameSync(partial, savePath);
  return true;
}

function removePartial(record: DownloadRecord): void {
  if (record.savePath && record.state === 'interrupted') rmSync(partialPath(record.savePath), { force: true });
}
