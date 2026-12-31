import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { app, session, shell, type Session } from 'electron';
import { isNewer, isRepository, parseRelease, type ReleaseFile } from '../../shared/update';
import type { UpdateState } from '../../shared/update-api';

const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
const ANSWER_TIMEOUT_MS = 20_000;
/** Ngắt khi không nhận thêm được gì trong khoảng này. */
const STALL_MS = 60_000;

/** Câu dành cho người dùng; mọi lỗi khác được báo chung. */
class UpdateError extends Error {}

export interface UpdaterEvents {
  onChanged(): void;
  onFound(version: string): void;
  /** Có hồ sơ nào đang mở cho phép tự kiểm tra không. */
  mayCheck(): boolean;
}

/** Tên kho nằm ở "updateRepository" trong package.json, ví dụ "ten/webcrm-tai-ve". */
export function configuredRepository(): string | null {
  try {
    const value = (JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { updateRepository?: unknown }).updateRepository;
    return isRepository(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Hỏi GitHub Releases xem có bản mới, tải về và kiểm tra mã SHA-256. Không gửi gì ngoài yêu cầu tải,
 * không dùng cookie hay token. Bộ cài chưa có chữ ký nên trên Mac và Ubuntu người dùng tự cài bản đã tải.
 */
export class Updater {
  private readonly repository = configuredRepository();
  private current: UpdateState = { status: this.repository ? 'idle' : 'off', version: null, notes: '', progress: 0, file: null, error: null };
  private file: ReleaseFile | null = null;
  private saved: string | null = null;
  private announced: string | null = null;

  constructor(private events: UpdaterEvents) {}

  get state(): UpdateState {
    return this.current;
  }

  start(): void {
    if (!this.repository) return;
    const run = (): void => {
      if (this.events.mayCheck()) void this.check(true);
    };
    setTimeout(run, FIRST_CHECK_MS).unref();
    setInterval(run, CHECK_EVERY_MS).unref();
  }

  /** `quiet`: tự kiểm tra ngầm, không có mạng thì thôi, không báo lỗi. */
  async check(quiet = false): Promise<void> {
    if (!this.repository || ['checking', 'downloading', 'ready'].includes(this.current.status)) return;
    const before = this.current;
    this.set({ status: 'checking', error: null });
    try {
      const response = await this.session.fetch(`https://api.github.com/repos/${this.repository}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS)
      });
      if (response.status === 404) throw new UpdateError('Kho GitHub chưa có bản phát hành nào.');
      if (response.status === 403 || response.status === 429) throw new UpdateError('GitHub đang giới hạn số lần hỏi. Hãy thử lại sau một giờ.');
      if (!response.ok) throw new UpdateError(`GitHub trả lời lỗi ${response.status}. Hãy thử lại sau.`);
      const release = parseRelease(await response.json(), this.repository, { platform: process.platform, arch: process.arch, system: process.getSystemVersion() });
      if (!release) throw new UpdateError('Không đọc được bản phát hành trên GitHub.');
      if (!isNewer(release.version, app.getVersion())) return this.set({ status: 'current', version: null, notes: '' });
      if (!release.file) throw new UpdateError(`Đã có bản ${release.version} nhưng chưa có file cho máy này.`);
      this.file = release.file;
      this.set({ status: 'available', version: release.version, notes: release.notes });
      if (this.announced !== release.version) this.events.onFound(this.announced = release.version);
    } catch (error) {
      if (quiet) this.set({ ...before });
      else this.fail(error, 'Không kết nối được tới GitHub. Hãy kiểm tra mạng.');
    }
  }

  async download(): Promise<void> {
    const file = this.file;
    if (!file || this.current.status === 'downloading' || this.current.status === 'ready') return;
    this.set({ status: 'downloading', progress: 0, error: null });
    const target = freePath(join(app.getPath('downloads'), file.name));
    const partial = `${target}.part`;
    try {
      await this.fetchTo(partial, file);
      await rename(partial, target);
      this.saved = target;
      this.set({ status: 'ready', progress: 1, file: basename(target) });
    } catch (error) {
      await rm(partial, { force: true }).catch(() => undefined);
      this.fail(error, 'Không tải được bản mới. Hãy kiểm tra mạng và chỗ trống trên ổ đĩa.');
    }
  }

  async open(): Promise<void> {
    if (!this.saved || !this.file || this.current.status !== 'ready') return;
    // File nằm trong thư mục Tải xuống từ lúc tải xong, nên kiểm tra lại ngay trước khi dùng.
    if (!existsSync(this.saved) || await hashOf(this.saved) !== this.file.sha256) {
      this.saved = null;
      this.set({ status: 'available', file: null, progress: 0, error: 'File đã tải không còn nguyên vẹn. Hãy tải lại.' });
      return;
    }
    if (process.platform !== 'win32') return shell.showItemInFolder(this.saved);
    const problem = await shell.openPath(this.saved);
    if (problem) this.set({ error: 'Windows không cho mở bộ cài. Hãy mở file trong thư mục Tải xuống.' });
    else app.quit();
  }

  private get session(): Session {
    // Không có "persist:" nên không ghi gì xuống đĩa và tách khỏi cookie của mọi hồ sơ.
    return session.fromPartition('webcrm-updates');
  }

  private async fetchTo(path: string, file: ReleaseFile): Promise<void> {
    const abort = new AbortController();
    let stall = setTimeout(() => abort.abort(), STALL_MS);
    const output = await open(path, 'wx');
    try {
      const response = await this.session.fetch(file.url, { credentials: 'omit', signal: abort.signal });
      if (!response.ok || !response.body) throw new UpdateError(`Không tải được bản mới (lỗi ${response.status}).`);
      const hash = createHash('sha256');
      const reader = response.body.getReader();
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(stall);
        stall = setTimeout(() => abort.abort(), STALL_MS);
        received += value.byteLength;
        if (received > file.size) break;
        hash.update(value);
        await output.writeFile(value);
        const progress = Math.floor(received / file.size * 100) / 100;
        if (progress !== this.current.progress) this.set({ progress });
      }
      if (received !== file.size || hash.digest('hex') !== file.sha256) {
        abort.abort();
        throw new UpdateError('File tải về không khớp với bản trên GitHub nên đã bị xóa. Hãy thử lại.');
      }
    } finally {
      clearTimeout(stall);
      await output.close();
    }
  }

  private fail(error: unknown, fallback: string): void {
    console.error('[webcrm] Cập nhật:', error);
    this.set({ status: 'error', error: error instanceof UpdateError ? error.message : fallback });
  }

  private set(changes: Partial<UpdateState>): void {
    this.current = { ...this.current, ...changes };
    this.events.onChanged();
  }
}

function freePath(path: string): string {
  const extension = extname(path);
  const stem = path.slice(0, -extension.length);
  for (let n = 1, candidate = path; ; candidate = `${stem} (${n++})${extension}`) {
    if (!existsSync(candidate) && !existsSync(`${candidate}.part`)) return candidate;
  }
}

async function hashOf(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}
