/**
 * Bộ dịch chạy trong một worker để giao diện không bị đứng. Khi gói (xem vite.config.mts), file đi kèm của Bergamot được nối ngay
 * sau mã này, nên biến Module phải được đặt xong trước đó. Worker không dùng mạng: giao diện đưa vào cả bộ máy lẫn bộ ngôn ngữ.
 */
import { prepareEngine, translate, type ModelSource } from '../../../electron/translate/core';
import type { WorkerReply, WorkerRequest } from '../src/translate-engine';

const worker = self as unknown as { onmessage: ((event: { data: WorkerRequest }) => void) | null; postMessage(reply: WorkerReply): void };
let give: (wasm: ArrayBuffer) => void = () => undefined;
const engine = prepareEngine(new Promise<ArrayBuffer>((done) => { give = done; }));
const files = new Map<string, Uint8Array[]>();

worker.onmessage = ({ data }) => {
  if (data.wasm) return give(data.wasm);
  const { id, models, texts } = data;
  engine.then((bergamot) => {
    for (const { pair, files: bytes } of models) if (bytes) files.set(pair, bytes.map((b) => new Uint8Array(b)));
    const sources = models.map(({ pair }): ModelSource => ({
      key: pair,
      read: () => {
        const [model, shortlist, ...vocabs] = files.get(pair) ?? [];
        if (!model || !shortlist) throw new Error('Thiếu bộ ngôn ngữ');
        files.delete(pair);
        return { model, shortlist, vocabs };
      }
    }));
    worker.postMessage({ id, texts: translate(bergamot, sources, texts) });
  }).catch((error: unknown) => worker.postMessage({ id, error: error instanceof Error ? error.message : String(error) }));
};
