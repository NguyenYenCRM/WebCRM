import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chmod, open, rename, rm } from 'node:fs/promises';
import { release } from 'node:os';
import { delimiter, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { createGunzip } from 'node:zlib';
import { session, type Session } from 'electron';
import type { MediaToolsState } from '../../../shared/media';
import { checksumOf, toolFiles, YT_DLP, type ToolFile } from './tool-list';

const UPDATE_EVERY_MS = 24 * 60 * 60 * 1000;
const STALL_MS = 60_000;

interface Installed {
  /** Tên công cụ → mã SHA-256 của file đã tải và tên file đang dùng. */
  files: Partial<Record<ToolFile['tool'], { sha256: string; name: string }>>;
  checkedAt: number;
}

class ToolError extends Error {}

/** Cài, cập nhật và chạy yt-dlp cùng ffmpeg. */
export class MediaTools {
  private readonly wanted = toolFiles(process.platform, process.arch, release());
  private readonly web: Session = session.fromPartition('webcrm-media-tools');
  private installed: Installed;
  private current: MediaToolsState;
  private work: Promise<void> | null = null;

  constructor(private folder: string, private onChanged: () => void) {
    this.installed = this.read();
    const status = !this.wanted ? 'unsupported' : this.missing().length === 0 && this.path('ffmpeg') ? 'ready' : 'missing';
    this.current = { status, progress: 0, bytes: this.missing().reduce((sum, f) => sum + f.bytes, 0), error: null };
  }

  get state(): MediaToolsState {
    return this.current;
  }

  get ready(): boolean {
    return this.current.status === 'ready';
  }

  install(): Promise<void> {
    this.work ??= this.run().finally(() => (this.work = null));
    return this.work;
  }

  /** Các trang video đổi thường xuyên nên yt-dlp cũ sẽ hỏng dần; mỗi ngày hỏi một lần, khi người dùng dùng tới. */
  async refresh(): Promise<void> {
    if (!this.ready || this.work || Date.now() - this.installed.checkedAt < UPDATE_EVERY_MS) return;
    const file = this.wanted!.find((f) => f.tool === 'yt-dlp')!;
    this.work = (async () => {
      const latest = await this.latestChecksum(file);
      if (latest !== this.installed.files['yt-dlp']?.sha256) await this.fetch(file, latest, () => undefined);
      this.installed.checkedAt = Date.now();
      this.save();
    })().catch((error: unknown) => console.error('[webcrm] Chưa cập nhật được yt-dlp:', error)).finally(() => (this.work = null));
    await this.work;
  }

  /** `detached` để dừng được cả các tiến trình con. */
  spawn(args: string[]): ChildProcess {
    const js = this.path('js');
    const common = [
      '--ignore-config', '--no-plugin-dirs', '--no-remote-components', '--no-warnings', '--encoding', 'utf-8',
      // Không giả vùng địa lý để vượt giới hạn của trang.
      '--xff', 'never', '--socket-timeout', '20', '--cache-dir', join(this.folder, 'cache'),
      '--ffmpeg-location', this.path('ffmpeg')!, '--no-js-runtimes',
      ...(js ? ['--js-runtimes', `${js.includes('deno') ? 'deno' : 'quickjs'}:${js}`] : [])
    ];
    return spawn(this.path('yt-dlp')!, [...common, ...args], {
      cwd: this.folder, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32'
    });
  }

  private path(tool: ToolFile['tool']): string | null {
    if (tool === 'ffmpeg' && process.platform === 'linux') return systemFfmpeg();
    const name = this.installed.files[tool]?.name;
    return name ? join(this.folder, name) : null;
  }

  private missing(): ToolFile[] {
    return (this.wanted ?? []).filter((f) => {
      const have = this.installed.files[f.tool];
      return !have || (f.sha256 !== null && have.sha256 !== f.sha256) || !existsSync(join(this.folder, have.name));
    });
  }

  private async run(): Promise<void> {
    if (!this.wanted || this.ready) return;
    const files = this.missing();
    const total = files.reduce((sum, f) => sum + f.bytes, 0) || 1;
    let done = 0;
    this.set({ status: 'installing', progress: 0, error: null });
    try {
      if (process.platform === 'linux' && !systemFfmpeg()) throw new ToolError('Máy chưa có ffmpeg. Hãy mở Terminal, chạy "sudo apt install ffmpeg" rồi thử lại.');
      for (const file of files) {
        const before = done;
        await this.fetch(file, file.sha256 ?? (await this.latestChecksum(file)), (received) => {
          const progress = Math.min(1, (before + received) / total);
          if (progress - this.current.progress >= 0.01) this.set({ progress });
        });
        done += file.bytes;
      }
      this.installed.checkedAt = Date.now();
      this.save();
      this.set({ status: 'ready', progress: 1, bytes: 0 });
    } catch (error) {
      console.error('[webcrm] Không cài được bộ công cụ video:', error);
      const text = error instanceof ToolError ? error.message
        : (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'Ổ đĩa đã đầy.' : 'Mất kết nối khi tải bộ công cụ. Hãy thử lại.';
      this.set({ status: 'missing', bytes: this.missing().reduce((sum, f) => sum + f.bytes, 0), error: text });
    }
  }

  private async latestChecksum(file: ToolFile): Promise<string> {
    const response = await this.web.fetch(`${YT_DLP}SHA2-256SUMS`, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    const hash = response.ok ? checksumOf(await response.text(), file.name) : null;
    if (!hash) throw new ToolError('Không đọc được danh sách bản mới của bộ công cụ. Hãy thử lại sau.');
    return hash;
  }

  /** Tải, kiểm tra mã SHA-256, giải nén rồi mới đưa vào dùng. */
  private async fetch(file: ToolFile, sha256: string, onProgress: (received: number) => void): Promise<void> {
    mkdirSync(this.folder, { recursive: true });
    const packed = join(this.folder, `${file.tool}.tai`);
    const unpacked = join(this.folder, `${file.tool}.moi`);
    try {
      await this.download(file.url, packed, sha256, onProgress);
      if (file.packed === 'gzip') await pipeline(createReadStream(packed), createGunzip(), createWriteStream(unpacked));
      else if (file.packed === 'zip') {
        // Chỉ Mac dùng file zip, và macOS luôn có sẵn unzip.
        const { stdout } = await promisify(execFile)('/usr/bin/unzip', ['-p', packed, file.name], { encoding: 'buffer', maxBuffer: 400_000_000 });
        writeFileSync(unpacked, stdout);
      } else await rename(packed, unpacked);
      await chmod(unpacked, 0o755);
      // Tên kèm mã, vì Windows không cho ghi đè chương trình đang chạy.
      const name = `${sha256.slice(0, 12)}-${file.name}`;
      await rename(unpacked, join(this.folder, name));
      this.installed.files[file.tool] = { sha256, name };
      this.save();
      for (const old of readdirSync(this.folder)) {
        if (old !== name && old.endsWith(`-${file.name}`)) await rm(join(this.folder, old), { force: true }).catch(() => undefined);
      }
    } finally {
      for (const path of [packed, unpacked]) await rm(path, { force: true }).catch(() => undefined);
    }
  }

  private async download(url: string, target: string, sha256: string, onProgress: (received: number) => void): Promise<void> {
    const abort = new AbortController();
    let stall = setTimeout(() => abort.abort(), STALL_MS);
    const output = await open(target, 'w');
    try {
      const response = await this.web.fetch(url, { credentials: 'omit', signal: abort.signal });
      if (!response.ok || !response.body) throw new ToolError(`Không tải được bộ công cụ (lỗi ${response.status}).`);
      const hash = createHash('sha256');
      const reader = response.body.getReader();
      for (let received = 0; ;) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(stall);
        stall = setTimeout(() => abort.abort(), STALL_MS);
        hash.update(value);
        await output.write(value);
        onProgress((received += value.byteLength));
      }
      if (hash.digest('hex') !== sha256) throw new ToolError('Bộ công cụ tải về không khớp mã kiểm tra nên đã bị bỏ. Hãy thử lại.');
    } finally {
      clearTimeout(stall);
      await output.close();
    }
  }

  private read(): Installed {
    try {
      const value = JSON.parse(readFileSync(join(this.folder, 'tools.json'), 'utf8')) as Installed;
      if (typeof value.files === 'object' && value.files) return { files: value.files, checkedAt: Number(value.checkedAt) || 0 };
    } catch { /* Chưa cài lần nào. */ }
    return { files: {}, checkedAt: 0 };
  }

  private save(): void {
    writeFileSync(join(this.folder, 'tools.json'), JSON.stringify(this.installed));
  }

  private set(changes: Partial<MediaToolsState>): void {
    this.current = { ...this.current, ...changes };
    this.onChanged();
  }
}

function systemFfmpeg(): string | null {
  const folders = ['/usr/bin', ...(process.env['PATH'] ?? '').split(delimiter)];
  return folders.filter(Boolean).map((folder) => join(folder, 'ffmpeg')).find((path) => existsSync(path)) ?? null;
}

/** Dừng yt-dlp cùng ffmpeg mà nó đã gọi. */
export function stopProcess(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', detached: true }).unref();
  else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch { /* Vừa tự kết thúc. */ }
  }
}
