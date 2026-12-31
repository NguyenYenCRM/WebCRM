import type { ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import type { DownloadRecord } from '../../database';
import type { DownloadSource } from '../download-tracker';
import { explain } from './formats';
import { stopProcess, type MediaTools } from './tools';

/** Đánh dấu trong danh sách tải xuống các mục do yt-dlp tải, để tiếp tục hay tải lại đúng cách. */
export const MEDIA_MIME = 'application/x-webcrm-media';
const PARAMETERS = 'https://webcrm.invalid/media';
const PROGRESS = 'WEBCRM';
const NOTIFY_MS = 300;

/** Mọi thứ cần để tải, và tải lại sau khi mở lại ứng dụng. */
export interface MediaRequest {
  url: string;
  format: string;
  mp3: number | null;
  /** Vị trí trong trang có nhiều video, từ 1. */
  entry: number;
  referrer: string;
  bytes: number;
}

/** Cất yêu cầu vào cột url_chain có sẵn, nên không phải đổi cơ sở dữ liệu. */
export function encodeRequest(r: MediaRequest): string[] {
  const query = new URLSearchParams({ f: r.format, mp3: String(r.mp3 ?? ''), n: String(r.entry), ref: r.referrer, b: String(r.bytes) });
  return [r.url, `${PARAMETERS}?${query}`];
}

export function decodeRequest({ urlChain: [url, extra] }: Pick<DownloadRecord, 'urlChain'>): MediaRequest | null {
  if (!url || !extra?.startsWith(PARAMETERS)) return null;
  const query = new URL(extra).searchParams;
  return { url, format: query.get('f') ?? 'b', mp3: Number(query.get('mp3')) || null, entry: Number(query.get('n')) || 1, referrer: query.get('ref') ?? '', bytes: Number(query.get('b')) || 0 };
}

/** Cùng yêu cầu thì cùng thư mục tạm, nhờ vậy tải tiếp được phần còn dở. */
export function workFolder(root: string, request: MediaRequest): string {
  const { url, format, mp3, entry } = request;
  return join(root, createHash('sha256').update(JSON.stringify([url, format, mp3, entry])).digest('hex').slice(0, 24));
}

/** Một lần tải bằng yt-dlp, có cùng hình dạng với DownloadItem của Electron để dùng chung trình quản lý tải xuống. */
export class MediaDownload extends EventEmitter implements DownloadSource {
  private state: ReturnType<DownloadSource['getState']> = 'progressing';
  private paused = false;
  private child: ChildProcess | null = null;
  /** Byte của từng luồng (hình, tiếng) đã và đang tải. */
  private parts = new Map<string, { received: number; total: number }>();
  private speed = 0;
  private finalBytes = 0;
  private lastNotice = 0;
  private readonly startedAt = Date.now() / 1000;

  constructor(
    private tools: MediaTools, readonly folder: string, private request: MediaRequest, private savePath: string,
    private options: { proxy: string; userAgent: string; onFailed: (message: string) => void; onSettled: (state: 'completed' | 'cancelled' | 'interrupted') => void }
  ) {
    super();
  }

  start(): void {
    const { request, options } = this;
    mkdirSync(this.folder, { recursive: true });
    this.speed = 0;
    const child = this.child = this.tools.spawn([
      '--newline', '--no-playlist', '--playlist-items', String(request.entry), '--no-mtime', '--continue',
      '--progress-delta', '0.3', '--proxy', options.proxy, '--retries', '5', '--fragment-retries', '5', '--abort-on-unavailable-fragments',
      '--concurrent-fragments', '4',
      '--progress-template', `download:${PROGRESS} %(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s %(progress.speed)s`,
      '-f', request.format,
      ...(request.mp3 ? ['-x', '--audio-format', 'mp3', '--audio-quality', `${request.mp3}K`] : ['--merge-output-format', 'mp4/webm/mkv']),
      ...(request.referrer ? ['--referer', request.referrer, '--user-agent', options.userAgent] : []),
      '-o', join(this.folder.replace(/%/g, '%%'), 'xong.%(ext)s'), '--', request.url
    ]);
    let errors = '';
    let pending = '';
    child.stderr!.setEncoding('utf8').on('data', (text: string) => (errors = (errors + text).slice(-8000)));
    child.stdout!.setEncoding('utf8').on('data', (text: string) => {
      const lines = (pending + text).split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) this.read(line);
    });
    let settled = false;
    const finish = (code: number | null): void => {
      if (settled) return;
      settled = true;
      if (this.child !== child) return;
      this.child = null;
      if (code === 0) this.complete();
      else this.fail(errors);
    };
    child.once('error', (error) => { errors += String(error); finish(null); });
    child.once('close', finish);
  }

  private read(line: string): void {
    const [mark, id, received, total, speed] = line.trim().split(' ');
    if (mark !== PROGRESS || !id) return;
    this.parts.set(id, { received: Math.round(Number(received)) || 0, total: Math.round(Number(total)) || 0 });
    this.speed = Math.round(Number(speed)) || 0;
    if (Date.now() - this.lastNotice < NOTIFY_MS) return;
    this.lastNotice = Date.now();
    this.emit('updated');
  }

  private complete(): void {
    try {
      // File trung gian có thêm mã định dạng trong tên, ví dụ "xong.f137.mp4".
      const result = readdirSync(this.folder).find((name) => /^xong\.[a-z0-9]+$/i.test(name));
      if (!result) throw new Error('yt-dlp không để lại file nào');
      const wanted = this.savePath.slice(0, this.savePath.length - extname(this.savePath).length);
      let target = this.savePath;
      if (extname(result) !== extname(target) || existsSync(target)) {
        for (let n = 0; ; n++) {
          target = `${wanted}${n ? ` (${n})` : ''}${extname(result)}`;
          if (!existsSync(target)) break;
        }
      }
      mkdirSync(dirname(target), { recursive: true });
      const source = join(this.folder, result);
      try {
        renameSync(source, target);
      } catch {
        copyFileSync(source, target); // Thư mục tải xuống nằm ở ổ đĩa khác.
      }
      this.savePath = target;
      this.finalBytes = statSync(target).size;
      this.discard();
      this.settle('completed');
    } catch (error) {
      this.fail(String(error));
    }
  }

  private fail(errors: string): void {
    console.error(`[webcrm] Không tải được video (${basename(this.savePath)}):`, errors.trim().split('\n').slice(-3).join('\n'));
    this.options.onFailed(explain(errors));
    this.settle('interrupted');
  }

  private settle(state: 'completed' | 'cancelled' | 'interrupted'): void {
    this.state = state;
    this.speed = 0;
    this.options.onSettled(state);
    this.emit('done', null, state);
  }

  private kill(): void {
    const child = this.child;
    this.child = null;
    if (child) stopProcess(child);
  }

  private discard(): void {
    // Trên Windows chương trình vừa dừng còn giữ file thêm một lúc; phần sót lại được dọn ở lần mở sau.
    try {
      rmSync(this.folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch { /* Dọn sau. */ }
  }

  pause(): void {
    if (this.state !== 'progressing' || this.paused) return;
    this.paused = true;
    this.speed = 0;
    this.kill();
  }

  resume(): void {
    if (this.state !== 'progressing' || !this.paused) return;
    this.paused = false;
    this.start();
  }

  cancel(): void {
    if (this.state !== 'progressing') return;
    const child = this.child;
    this.kill();
    if (child) child.once('close', () => this.discard());
    this.discard();
    this.settle('cancelled');
  }

  private sum(key: 'received' | 'total'): number {
    return [...this.parts.values()].reduce((sum, part) => sum + part[key], 0);
  }

  getState() { return this.state; }
  isPaused() { return this.paused; }
  canResume() { return this.paused; }
  getURL() { return this.request.url; }
  getURLChain() { return encodeRequest(this.request); }
  getFilename() { return basename(this.savePath); }
  getSavePath() { return this.savePath; }
  getMimeType() { return MEDIA_MIME; }
  getETag() { return ''; }
  getLastModifiedTime() { return ''; }
  getStartTime() { return this.startedAt; }
  getCurrentBytesPerSecond() { return this.speed; }
  getReceivedBytes() { return this.finalBytes || this.sum('received'); }
  getTotalBytes() {
    if (this.finalBytes) return this.finalBytes;
    // Tiếng chỉ bắt đầu tải sau khi hình xong, nên lúc đầu dựa vào tổng đã biết từ danh sách.
    return this.parts.size || this.request.bytes ? Math.max(this.request.bytes, this.sum('total'), this.sum('received')) : 0;
  }
}
