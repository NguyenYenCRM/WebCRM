import { join } from 'node:path';
import { utilityProcess, type UtilityProcess } from 'electron';
import type { EngineReply, EngineRequest, ModelFiles } from '../../translate/engine';

const TIMEOUT_MS = 90_000;
/** Không dịch gì trong chừng này thì tắt tiến trình để trả lại bộ nhớ. */
const IDLE_MS = 120_000;

interface Waiting {
  resolve(texts: string[]): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

/** Gửi chữ cho tiến trình dịch, lần lượt từng yêu cầu; mở lại tiến trình khi nó sập hoặc treo. */
export class EngineClient {
  private process: UtilityProcess | null = null;
  private waiting = new Map<number, Waiting>();
  private queue: Promise<unknown> = Promise.resolve();
  private idle: NodeJS.Timeout | null = null;
  private lastId = 0;

  /** Kết quả null ở đoạn nào thì đoạn đó không dịch được và phải giữ nguyên. */
  translate(models: ModelFiles[], texts: string[]): Promise<(string | null)[]> {
    const work = this.queue.then(() => this.run(models, texts));
    this.queue = work.catch(() => undefined);
    return work;
  }

  stop(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const child = this.process;
    this.process = null;
    child?.kill();
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(new Error('Tiến trình dịch đã dừng.'));
    }
    this.waiting.clear();
  }

  private async run(models: ModelFiles[], texts: string[]): Promise<(string | null)[]> {
    try {
      return await this.send(models, texts);
    } catch (error) {
      console.error('[webcrm] Bộ dịch gặp lỗi, mở lại:', error);
      this.stop();
    }
    // Thường chỉ một đoạn làm hỏng cả lượt: thử lại từng đoạn để giữ được các đoạn còn lại.
    const result: (string | null)[] = [];
    for (const text of texts) {
      result.push(await this.send(models, [text]).then(([translated]) => translated ?? null, () => {
        this.stop();
        return null;
      }));
      if (result.length >= 3 && result.every((r) => r === null)) break;
    }
    if (result.every((r) => r === null)) throw new Error('Bộ dịch không chạy được.');
    return result;
  }

  private send(models: ModelFiles[], texts: string[]): Promise<string[]> {
    const child = (this.process ??= this.start());
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), IDLE_MS);
    const id = ++this.lastId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop(), TIMEOUT_MS);
      this.waiting.set(id, { resolve, reject, timer });
      child.postMessage({ id, models, texts } satisfies EngineRequest);
    });
  }

  private start(): UtilityProcess {
    const child = utilityProcess.fork(join(__dirname, 'translate-engine.js'), [], { serviceName: 'WebCRM dịch', stdio: 'ignore' });
    child.on('message', ({ id, texts, error }: EngineReply) => {
      const entry = this.waiting.get(id);
      if (!entry) return;
      this.waiting.delete(id);
      clearTimeout(entry.timer);
      if (texts) entry.resolve(texts);
      else entry.reject(new Error(error));
    });
    child.once('exit', () => {
      if (this.process === child) this.stop();
    });
    return child;
  }
}
