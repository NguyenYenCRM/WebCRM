/**
 * Tiến trình riêng chạy bộ dịch Bergamot (WebAssembly, giấy phép MPL-2.0), nhân của chức năng dịch trong Firefox.
 * Không dùng mạng: chỉ đọc các file ngôn ngữ đã tải và trả lại chữ đã dịch.
 */
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import gluePath from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.js?asset';
import wasmPath from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.wasm?asset';
import { prepareEngine, translate, type ModelSource } from './core';

export interface ModelFiles {
  pair: string;
  model: string;
  shortlist: string;
  /** Một file dùng chung, hoặc hai file cho ngôn ngữ nguồn và đích. */
  vocabs: string[];
}
export interface EngineRequest {
  id: number;
  models: ModelFiles[];
  /** Mỗi đoạn là HTML chỉ gồm chữ, thẻ <b id> và <img id>. */
  texts: string[];
}
export interface EngineReply {
  id: number;
  texts?: string[];
  error?: string;
}

const engine = prepareEngine(Promise.resolve(readFileSync(wasmPath)));
runInThisContext(readFileSync(gluePath, 'utf8'), { filename: gluePath });

const sourceOf = (files: ModelFiles): ModelSource => ({
  key: files.model,
  read: () => ({ model: readFileSync(files.model), shortlist: readFileSync(files.shortlist), vocabs: files.vocabs.map((path) => readFileSync(path)) })
});

process.parentPort.on('message', ({ data }: { data: EngineRequest }) => {
  const reply = (answer: Omit<EngineReply, 'id'>): void => process.parentPort.postMessage({ id: data.id, ...answer } satisfies EngineReply);
  engine.then((bergamot) => reply({ texts: translate(bergamot, data.models.map(sourceOf), data.texts) })).catch((error: unknown) => reply({ error: error instanceof Error ? error.message : String(error) }));
});
