/** Lõi của bộ dịch Bergamot (WebAssembly, giấy phép MPL-2.0), dùng chung cho tiến trình dịch trên máy tính và worker trên điện thoại. */

/** Nội dung một bộ ngôn ngữ; `read` chỉ được gọi khi bộ này chưa nằm trong bộ nhớ. */
export interface ModelSource {
  key: string;
  read(): { model: Uint8Array; shortlist: Uint8Array; vocabs: Uint8Array[] };
}

interface Native { delete(): void }
interface NativeList<T> extends Native { push_back(item: T): void }
interface Responses extends Native { get(index: number): { getTranslatedText(): string } }
interface Memory extends Native { getByteArrayView(): Int8Array }
export interface Bergamot {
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

/** Chuẩn bị biến Module mà file đi kèm bộ dịch sẽ đọc khi chạy. */
export function prepareEngine(wasm: Promise<BufferSource>): Promise<Bergamot> {
  return new Promise((resolve, reject) => {
    const module: Record<string, unknown> = {
      print: () => undefined,
      printErr: () => undefined,
      instantiateWasm(imports: WebAssembly.Imports, accept: (instance: WebAssembly.Instance) => void) {
        const wasm_gemm = Object.fromEntries(Object.entries(GEMM).map(([name, own]) => [name, (...args: unknown[]) => (module as unknown as Bergamot).asm[own]!(...args)]));
        wasm.then((bytes) => WebAssembly.instantiate(bytes, { ...imports, wasm_gemm })).then(({ instance }) => accept(instance)).catch(reject);
        return {};
      },
      onRuntimeInitialized: () => resolve(module as unknown as Bergamot)
    };
    (globalThis as Record<string, unknown>)['Module'] = module;
  });
}

let service: InstanceType<Bergamot['BlockingService']> | null = null;
const loaded = new Map<string, Native>();

function toMemory(bergamot: Bergamot, bytes: Uint8Array, alignment: number): Memory {
  const memory = new bergamot.AlignedMemory(bytes.byteLength, alignment);
  memory.getByteArrayView().set(bytes);
  return memory;
}

function modelFor(bergamot: Bergamot, { key, read }: ModelSource): Native {
  const model = loaded.get(key) ?? (() => {
    const files = read();
    const vocabs = new bergamot.AlignedMemoryList();
    for (const vocab of files.vocabs) vocabs.push_back(toMemory(bergamot, vocab, 64));
    return new bergamot.TranslationModel(CONFIG, toMemory(bergamot, files.model, 256), toMemory(bergamot, files.shortlist, 64), vocabs, null);
  })();
  // Đưa xuống cuối: đầu danh sách là bộ lâu nhất chưa dùng.
  loaded.delete(key);
  loaded.set(key, model);
  return model;
}

/** Mỗi đoạn là HTML chỉ gồm chữ, thẻ <b id> và <img id>. Hai bộ ngôn ngữ: dịch qua tiếng trung gian. */
export function translate(bergamot: Bergamot, models: readonly ModelSource[], texts: readonly string[]): string[] {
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
