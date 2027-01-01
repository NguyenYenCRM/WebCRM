/** Gửi chữ cho worker dịch, lần lượt từng yêu cầu. */

export type WorkerRequest =
  | { wasm: ArrayBuffer }
  | { wasm?: undefined; id: number; models: { pair: string; files: ArrayBuffer[] | null }[]; texts: string[] };
export interface WorkerReply { id: number; texts?: string[]; error?: string }

const TIMEOUT_MS = 90_000;
/** Không dịch gì trong chừng này thì tắt worker để trả lại bộ nhớ. */
const IDLE_MS = 60_000;
/** Mỗi bộ ngôn ngữ chiếm vài chục MB; quá số này thì bắt đầu lại từ đầu. */
const MAX_PAIRS = 2;

export class TranslateEngine {
  private worker: Worker | null = null;
  private loaded = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private idle = 0;
  private lastId = 0;

  /** `read`: các file của một cặp ngôn ngữ, đã giải nén. */
  constructor(private readonly read: (pair: string) => Promise<ArrayBuffer[]>) {}

  /** Kết quả null ở đoạn nào thì đoạn đó không dịch được và phải giữ nguyên. */
  translate(pairs: string[], texts: string[]): Promise<(string | null)[]> {
    const work = this.queue.then(() => this.run(pairs, texts));
    this.queue = work.catch(() => undefined);
    return work;
  }

  stop(): void {
    clearTimeout(this.idle);
    this.worker?.terminate();
    this.worker = null;
    this.loaded.clear();
  }

  private async run(pairs: string[], texts: string[]): Promise<(string | null)[]> {
    try {
      return await this.send(pairs, texts);
    } catch (error) {
      console.error('[webcrm] Bộ dịch gặp lỗi, mở lại:', error);
      this.stop();
    }
    // Thường chỉ một đoạn làm hỏng cả lượt: thử lại từng đoạn để giữ được các đoạn còn lại.
    const result: (string | null)[] = [];
    for (const text of texts) {
      result.push(await this.send(pairs, [text]).then(([translated]) => translated ?? null, () => { this.stop(); return null; }));
      if (result.length >= 3 && result.every((r) => r === null)) break;
    }
    if (result.every((r) => r === null)) throw new Error('Bộ dịch không chạy được.');
    return texts.map((_, i) => result[i] ?? null);
  }

  private async send(pairs: string[], texts: string[]): Promise<string[]> {
    clearTimeout(this.idle);
    this.idle = window.setTimeout(() => this.stop(), TIMEOUT_MS + IDLE_MS);
    if (new Set([...this.loaded, ...pairs]).size > Math.max(MAX_PAIRS, pairs.length)) this.stop();
    const worker = (this.worker ??= await this.start());
    const models = await Promise.all(pairs.map(async (pair) => ({ pair, files: this.loaded.has(pair) ? null : await this.read(pair) })));
    for (const pair of pairs) this.loaded.add(pair);
    const id = ++this.lastId;
    try {
      return await new Promise<string[]>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Bộ dịch không trả lời.')), TIMEOUT_MS);
        worker.onmessage = ({ data }: { data: WorkerReply }) => {
          if (data.id !== id) return;
          clearTimeout(timer);
          if (data.texts) resolve(data.texts);
          else reject(new Error(data.error));
        };
        worker.onerror = (event) => { clearTimeout(timer); reject(new Error(event.message || 'Worker dịch đã dừng.')); };
        worker.postMessage({ id, models, texts } satisfies WorkerRequest, models.flatMap((m) => m.files ?? []));
      });
    } finally {
      clearTimeout(this.idle);
      if (this.worker) this.idle = window.setTimeout(() => this.stop(), IDLE_MS);
    }
  }

  private async start(): Promise<Worker> {
    const worker = new Worker('./bo-dich.js');
    const wasm = await (await fetch('./bo-dich.wasm')).arrayBuffer();
    worker.postMessage({ wasm } satisfies WorkerRequest, [wasm]);
    return worker;
  }
}
