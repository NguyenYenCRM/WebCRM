/**
 * Tiến trình riêng chạy bộ dịch Bergamot (WebAssembly, giấy phép MPL-2.0), nhân của chức năng dịch trong Firefox.
 * Không dùng mạng: chỉ đọc các file ngôn ngữ đã tải và trả lại chữ đã dịch.
 */
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import gluePath from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.js?asset';
import wasmPath from '@browsermt/bergamot-translator/worker/bergamot-translator-worker.wasm?asset';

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

interface Native { delete(): void }
interface NativeList<T> extends Native { push_back(item: T): void }
interface Responses extends Native { get(index: number): { getTranslatedText(): string } }
interface Memory extends Native { getByteArrayView(): Int8Array }
interface Bergamot {
  asm: Record<string, (...args: unknown[]) => unknown>;
  BlockingService: new (options: { cacheSize: number }) => {
    translate(model: Native, texts: Native, options: Native): Responses;
    translateViaPivoting(first: Native, second: Native, texts: Native, options: Native): Responses;
  };
  AlignedMemory: new (size: number, alignment: number) => Memory;
  AlignedMemoryList: new () => NativeList<Memory>;
  TranslationModel: new (config: string, model: Memory, shortlist: Memory, vocabs: Native, quality: null) => Native;
  VectorString: new () => NativeList<string>;
  VectorResponseOptions: new () => NativeList<{ qualityScores: boolean; alignment: boolean; html: boolean }>;
}

const CONFIG = [
  'beam-size: 1', 'normalize: 1.0', 'word-penalty: 0', 'cpu-threads: 0', 'gemm-precision: int8shiftAlphaAll', 'skip-cost: true',
  'alignment: soft', 'quiet: true', 'quiet-translation: true', 'max-length-break: 128', 'mini-batch-words: 256', 'workspace: 128', 'max-length-factor: 2.0'
].join('\n') + '\n';
/** Hàm nhân ma trận mà bộ dịch đòi từ bên ngoài → bản có sẵn trong chính file WebAssembly. */
const GEMM = {
  int8_prepare_a: 'int8PrepareAFallback',
  int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback',
  int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback'
};
/** Mỗi bộ ngôn ngữ chiếm vài chục MB bộ nhớ. */
const MAX_MODELS = 3;

function loadEngine(): Promise<Bergamot> {
  return new Promise((resolve, reject) => {
    const module: Record<string, unknown> = {
      print: () => undefined,
      printErr: () => undefined,
      instantiateWasm(imports: WebAssembly.Imports, accept: (instance: WebAssembly.Instance) => void) {
        const wasm_gemm = Object.fromEntries(Object.entries(GEMM).map(([name, own]) => [name, (...args: unknown[]) => (module as unknown as Bergamot).asm[own]!(...args)]));
        WebAssembly.instantiate(readFileSync(wasmPath), { ...imports, wasm_gemm }).then(({ instance }) => accept(instance)).catch(reject);
        return {};
      },
      onRuntimeInitialized: () => resolve(module as unknown as Bergamot)
    };
    // File đi kèm bộ dịch đọc biến toàn cục Module.
    (globalThis as Record<string, unknown>)['Module'] = module;
    runInThisContext(readFileSync(gluePath, 'utf8'), { filename: gluePath });
  });
}

const engine = loadEngine();
let service: InstanceType<Bergamot['BlockingService']> | null = null;
const loaded = new Map<string, Native>();

function toMemory(bergamot: Bergamot, path: string, alignment: number): Memory {
  const bytes = readFileSync(path);
  const memory = new bergamot.AlignedMemory(bytes.byteLength, alignment);
  memory.getByteArrayView().set(bytes);
  return memory;
}

function modelFor(bergamot: Bergamot, files: ModelFiles): Native {
  const key = files.model;
  const model = loaded.get(key) ?? (() => {
    const vocabs = new bergamot.AlignedMemoryList();
    for (const path of files.vocabs) vocabs.push_back(toMemory(bergamot, path, 64));
    return new bergamot.TranslationModel(CONFIG, toMemory(bergamot, files.model, 256), toMemory(bergamot, files.shortlist, 64), vocabs, null);
  })();
  // Đưa xuống cuối: đầu danh sách là bộ lâu nhất chưa dùng.
  loaded.delete(key);
  loaded.set(key, model);
  return model;
}

function translate(bergamot: Bergamot, { models, texts }: EngineRequest): string[] {
  service ??= new bergamot.BlockingService({ cacheSize: 0 });
  const [first, second] = models.map((m) => modelFor(bergamot, m));
  for (const [key, model] of loaded) {
    if (loaded.size <= MAX_MODELS) break;
    loaded.delete(key);
    model.delete();
  }
  const input = new bergamot.VectorString();
  const options = new bergamot.VectorResponseOptions();
  for (const text of texts) {
    input.push_back(text);
    options.push_back({ qualityScores: false, alignment: false, html: true });
  }
  const answers = second ? service.translateViaPivoting(first!, second, input, options) : service.translate(first!, input, options);
  input.delete();
  options.delete();
  const result = texts.map((_, i) => answers.get(i).getTranslatedText());
  answers.delete();
  return result;
}

process.parentPort.on('message', ({ data }: { data: EngineRequest }) => {
  const reply = (answer: Omit<EngineReply, 'id'>): void => process.parentPort.postMessage({ id: data.id, ...answer } satisfies EngineReply);
  engine.then((bergamot) => reply({ texts: translate(bergamot, data) })).catch((error: unknown) => reply({ error: error instanceof Error ? error.message : String(error) }));
});
