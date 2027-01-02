import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, open, readdir, rename, rm } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { app, powerMonitor, session, shell, type Session } from 'electron';
import { isNewer, isRepository, parseRelease, parseVersion, type ReleaseFile } from '../../shared/update';
import type { UpdateState, UpdateWay } from '../../shared/update-api';
import { installAfterQuit, installWithPassword, prepareInstall } from './install-update';

const FIRST_CHECK_MS = 15_000;
/** GitHub cho mỗi địa chỉ mạng hỏi 60 lần một giờ. */
const CHECK_EVERY_MS = 60 * 60 * 1000;
const ANSWER_TIMEOUT_MS = 20_000;
/** Ngắt khi không nhận thêm được gì trong khoảng này. */
const STALL_MS = 60_000;
const MAX_TRIES = 2;

/** Câu dành cho người dùng; mọi lỗi khác được báo chung. */
class UpdateError extends Error {}

export interface UpdaterEvents {
  onChanged(): void;
  /** Bản mới đã tải và kiểm tra xong. Chỉ gọi một lần cho mỗi bản. */
  onReady(version: string, way: UpdateWay): void;
  /** Có hồ sơ nào đang mở cho phép tự cập nhật không. */
  allowed(): boolean;
  /** Các hồ sơ đang mở, để mở lại đúng như vậy sau khi cập nhật. */
  profiles(): string[];
  /** Hỏi trước khi đóng ứng dụng, nếu việc đó làm mất gì. */
  confirm(): Promise<boolean>;
}

/** Ghi lại việc đang cài, để lần mở sau biết đã thành công chưa. */
interface Attempt {
  version: string;
  /** Số lần đã thử cài bản này. */
  tries: number;
  reopen: string[];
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
 * Hỏi GitHub Releases xem có bản mới, tải ngầm, kiểm tra mã SHA-256 rồi cài khi người dùng đóng ứng dụng.
 * Không gửi gì ngoài yêu cầu tải, không dùng cookie hay token. Không bao giờ tự đóng ứng dụng khi còn cửa sổ đang mở.
 */
export class Updater {
  private readonly repository = configuredRepository();
  private readonly folder = join(app.getPath('userData'), 'updates');
  private readonly record = join(this.folder, 'dang-cai.json');
  private current: UpdateState = { status: this.repository ? 'idle' : 'off', version: null, notes: '', progress: 0, way: null, file: null, error: null };
  private file: ReleaseFile | null = null;
  /** Bản đã sẵn sàng để cài. */
  private prepared: { version: string; way: UpdateWay; path: string; cdhash?: string } | null = null;
  private attempt: Attempt | null = null;
  private announced: string | null = null;
  private busy = false;
  /** Các hồ sơ cần mở lại; null khi người dùng chỉ đóng ứng dụng như bình thường. */
  private reopen: string[] | null = null;
  private shuttingDown = false;
  private unattended = false;

  constructor(private events: UpdaterEvents) {}

  get state(): UpdateState {
    return this.current;
  }

  get installsOnQuit(): boolean {
    return this.prepared?.way === 'self' && this.events.allowed();
  }

  /** Gọi trước khi mở cửa sổ đầu tiên: xem lần cài trước có thành công không và những hồ sơ nào cần mở lại. */
  begin(): { updatedTo: string | null; reopen: string[] } {
    this.attempt = readAttempt(this.record);
    if (!this.attempt) return { updatedTo: null, reopen: [] };
    const { version, reopen } = this.attempt;
    const done = !isNewer(version, app.getVersion());
    this.attempt = done ? null : { ...this.attempt, reopen: [] };
    this.remember();
    if (done) void this.clean('').catch(() => undefined);
    return { updatedTo: done ? app.getVersion() : null, reopen };
  }

  start(): void {
    if (!this.repository) return;
    const run = (): void => {
      if (this.events.allowed()) void this.check(true);
    };
    setTimeout(run, FIRST_CHECK_MS).unref();
    setInterval(run, CHECK_EVERY_MS).unref();
    // Khi máy Mac đang tắt thì không bắt đầu thay ứng dụng.
    if (process.platform === 'darwin') powerMonitor.on('shutdown', () => { this.shuttingDown = true; });
  }

  /** `quiet`: tự kiểm tra ngầm, không có mạng thì thôi, không báo lỗi. */
  async check(quiet = false): Promise<void> {
    if (!this.repository || this.busy) return;
    this.busy = true;
    const before = this.current;
    try {
      // Đang có bản chờ cài thì vẫn hỏi, vì có thể đã ra bản mới hơn hoặc bản đó bị rút lại.
      if (!quiet || !this.prepared) this.set({ status: 'checking', error: null });
      const response = await this.session.fetch(`https://api.github.com/repos/${this.repository}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS)
      });
      if (response.status === 404) throw new UpdateError('Kho GitHub chưa có bản phát hành nào.');
      if (response.status === 403 || response.status === 429) throw new UpdateError('GitHub đang giới hạn số lần hỏi. Hãy thử lại sau một giờ.');
      if (!response.ok) throw new UpdateError(`GitHub trả lời lỗi ${response.status}. Hãy thử lại sau.`);
      const release = parseRelease(await response.json(), this.repository, { platform: process.platform, arch: process.arch, system: process.getSystemVersion() });
      if (!release) throw new UpdateError('Không đọc được bản phát hành trên GitHub.');
      if (release.version === this.prepared?.version) return this.set({ ...before });
      this.prepared = null;
      if (!isNewer(release.version, app.getVersion())) return this.set({ status: 'current', version: null, notes: '', way: null, file: null, error: null });
      if (!release.file) throw new UpdateError(`Đã có bản ${release.version} nhưng chưa có file cho máy này.`);
      this.file = release.file;
      this.set({ status: 'available', version: release.version, notes: release.notes, way: null, file: null, error: null });
    } catch (error) {
      if (quiet) this.set({ ...before });
      else if (this.prepared) this.set({ ...before, error: 'Chưa hỏi được GitHub xem có bản mới hơn không.' });
      else this.fail(error, 'Không kết nối được tới GitHub. Hãy kiểm tra mạng.');
      return;
    } finally {
      this.busy = false;
    }
    if (this.events.allowed()) await this.download(quiet);
  }

  async download(quiet = false): Promise<void> {
    const { file, current: { version } } = this;
    if (!file || !version || this.busy || this.prepared) return;
    this.busy = true;
    this.set({ status: 'downloading', progress: 0, error: null });
    const target = join(this.folder, file.name);
    const partial = `${target}.part`;
    try {
      await mkdir(this.folder, { recursive: true });
      await this.clean(file.name);
      // Đã tải từ lần mở trước nhưng chưa kịp cài.
      if (!existsSync(target) || await hashOf(target) !== file.sha256) {
        await this.fetchTo(partial, file);
        await rename(partial, target);
      }
      const ready = await prepareInstall(target, version, this.folder);
      // Cài hai lần không được (máy chặn, hết chỗ…) thì thôi tự cài bản này, kẻo lặp mãi.
      const given = this.attempt?.version === version && this.attempt.tries >= MAX_TRIES ? { way: 'manual' as const, path: target } : ready;
      this.prepared = { version, ...given };
      this.set({ status: 'ready', progress: 1, way: given.way });
      if (this.announced !== version) this.events.onReady(this.announced = version, given.way);
    } catch (error) {
      await rm(partial, { force: true }).catch(() => undefined);
      if (quiet) {
        console.error('[webcrm] Cập nhật:', error);
        this.set({ status: 'available', progress: 0 });
      } else this.fail(error, 'Không tải được bản mới. Hãy kiểm tra mạng và chỗ trống trên ổ đĩa.');
    } finally {
      this.busy = false;
    }
  }

  /** Người dùng muốn dùng bản mới ngay. */
  async open(): Promise<void> {
    const { prepared, file } = this;
    if (!prepared || !file || this.current.status !== 'ready') return;
    if (prepared.way === 'self') {
      if (!(await this.events.confirm())) return;
      this.reopen = this.events.profiles();
      return app.quit();
    }
    if (!existsSync(prepared.path) || await hashOf(prepared.path) !== file.sha256) {
      this.prepared = null;
      return this.set({ status: 'available', way: null, file: null, progress: 0, error: 'File đã tải không còn nguyên vẹn. Hãy tải lại.' });
    }
    if (prepared.way === 'password') return this.installOnUbuntu(prepared, file);
    const target = freePath(join(app.getPath('downloads'), file.name));
    try {
      await copyFile(prepared.path, target);
    } catch {
      return this.set({ error: 'Không chép được file vào thư mục Tải xuống.' });
    }
    this.set({ file: basename(target), error: null });
    shell.showItemInFolder(target);
  }

  /** Không còn cửa sổ nào và không ai đang dùng: cài luôn, bản mới mở phía sau để không chen ngang việc khác. */
  installUnattended(): void {
    this.unattended = true;
    app.quit();
  }

  /** Người dùng giữ lại một trang, ứng dụng không đóng nữa. */
  stay(): void {
    this.unattended = false;
    this.reopen = null;
  }

  /** Ứng dụng đang thoát, mọi cửa sổ đã đóng. */
  finish(): void {
    const { prepared, attempt } = this;
    if (prepared?.way !== 'self' || this.shuttingDown || !(this.reopen || this.events.allowed())) return;
    this.attempt = { version: prepared.version, tries: (attempt?.version === prepared.version ? attempt.tries : 0) + 1, reopen: this.reopen ?? [] };
    this.remember();
    installAfterQuit(prepared, !this.unattended);
  }

  private async installOnUbuntu({ version, path }: { version: string; path: string }, { sha256 }: ReleaseFile): Promise<void> {
    if (!(await this.events.confirm())) return;
    this.set({ status: 'installing', error: null });
    const result = await installWithPassword(path, sha256);
    if (result !== 'done') {
      if (result === 'failed') this.prepared = { version, way: 'manual', path };
      return this.set({ status: 'ready', way: this.prepared?.way ?? null, error: result === 'refused' ? 'Chưa cài vì bạn chưa nhập mật khẩu.' : 'Ubuntu không cài được bản mới. Hãy cài bằng file đã tải.' });
    }
    this.attempt = { version, tries: 1, reopen: this.events.profiles() };
    this.remember();
    this.prepared = null;
    app.relaunch();
    app.quit();
  }

  /** Xóa file của các bản cũ. Chạy lệnh rm vì module fs của Electron không xóa được thư mục có app.asar. */
  private async clean(keep: string): Promise<void> {
    for (const name of await readdir(this.folder)) {
      if (name === keep || name === basename(this.record)) continue;
      const path = join(this.folder, name);
      if (process.platform === 'win32') await rm(path, { recursive: true, force: true });
      else await promisify(execFile)('/bin/rm', ['-rf', path]);
    }
  }

  private remember(): void {
    try {
      mkdirSync(this.folder, { recursive: true });
      if (this.attempt) writeFileSync(this.record, JSON.stringify(this.attempt));
      else rmSync(this.record, { force: true });
    } catch (error) {
      console.error('[webcrm] Cập nhật:', error);
    }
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

function readAttempt(path: string): Attempt | null {
  try {
    const { version, tries, reopen } = JSON.parse(readFileSync(path, 'utf8')) as Partial<Attempt>;
    if (!parseVersion(version) || typeof tries !== 'number' || !Array.isArray(reopen)) return null;
    return { version: String(version), tries, reopen: reopen.filter((id) => typeof id === 'string') };
  } catch {
    return null;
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
