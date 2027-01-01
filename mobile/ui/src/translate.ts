/** Dịch trang đang mở ngay trên máy; mạng chỉ dùng để tải bộ ngôn ngữ của Mozilla. Cùng cách làm với bản máy tính. */
import { bytesToHex } from '@noble/hashes/utils';
import { sha256 } from '@noble/hashes/sha256';
import { detectLanguage } from '../../../electron/main/translate/detect';
import { knownLabel, polish } from '../../../electron/main/translate/polish';
import { MODELS_HOME, parseRegistry, REGISTRY_URL, type Registry } from '../../../electron/main/translate/registry';
import { isSignInPage, NO_TRANSLATION, pairsFor, type Source, type Target, type TranslationState } from '../../../shared/translate';
import { nativeFetch } from './http';
import { native, onReceived } from './native';
import type { AgentCalls } from './page-messages';
import { TranslateEngine } from './translate-engine';

/** Lỗi có câu giải thích cho người dùng. */
export class ModelError extends Error {}
/** Trang dựng bằng JavaScript thường chưa có chữ lúc báo tải xong. */
const LATE_LOOK_MS = 2000;

export type Ask = <K extends keyof AgentCalls>(name: K, ...args: AgentCalls[K][0]) => Promise<AgentCalls[K][1]>;

/* ---- Bộ ngôn ngữ ---- */

/** Safari 16.4 trở lên và Chrome 91 trở lên mới chạy được bộ dịch. */
export const canTranslate = (): boolean => typeof DecompressionStream === 'function' && typeof WebAssembly === 'object'
  // Một hàm nhỏ nhất dùng SIMD.
  && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));

async function unpack(packed: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(packed, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return packed;
  return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

let registry: Registry | null = null;
async function list(signal: AbortSignal): Promise<Registry> {
  if (registry) return registry;
  const answer = await nativeFetch(REGISTRY_URL, { signal });
  const read = parseRegistry(await answer.json().catch(() => null));
  if (!Object.keys(read).length) throw new ModelError('Không đọc được danh sách bộ ngôn ngữ. Hãy thử lại sau.');
  return (registry = read);
}

const nameOf = (pair: string, part: string): string => `${pair}.${part}`;
/** File `xong` ghi số file từ vựng, được tải sau cùng nên có nó nghĩa là đủ bộ. */
async function partsOf(pair: string, signal?: AbortSignal): Promise<string[] | null> {
  const files = await native('fileList', {});
  const parts = ['model', 'shortlist', 'vocab0'].map((p) => nameOf(pair, p));
  if (!parts.every((p) => p in files)) return null;
  signal?.throwIfAborted();
  return nameOf(pair, 'vocab1') in files ? [...parts, nameOf(pair, 'vocab1')] : parts;
}
const load = async (name: string): Promise<ArrayBuffer> => {
  const answer = await fetch(new URL(`/models/${name}`, location.href));
  if (!answer.ok) throw new ModelError('Bộ ngôn ngữ vừa bị xóa. Hãy dịch lại.');
  return answer.arrayBuffer();
};

async function download(pairs: string[], signal: AbortSignal, onProgress: (received: number, total: number) => void): Promise<void> {
  const missing = (await Promise.all(pairs.map(async (pair) => ((await partsOf(pair)) ? [] : [pair])))).flat();
  if (!missing.length) return;
  const all = await list(signal);
  const wanted = missing.flatMap((pair) => {
    const entry = all[pair];
    if (!entry) throw new ModelError('Chưa có bộ dịch cho ngôn ngữ này.');
    // Từ vựng thứ nhất được tải sau cùng, nên máy tắt giữa chừng thì bộ này vẫn được coi là thiếu.
    return [{ pair, part: 'model', path: entry.model, sha: entry.sha256 }, { pair, part: 'shortlist', path: entry.shortlist, sha: null },
      ...entry.vocabs.map((path, i) => ({ pair, part: `vocab${i}`, path, sha: null })).reverse()];
  });
  const sizes = new Map<string, { received: number; total: number }>();
  for (const { pair, part, path, sha } of wanted) {
    signal.throwIfAborted();
    const name = nameOf(pair, part);
    const id = `f${name}`;
    const stop = onReceived(id, (received, total) => {
      sizes.set(name, { received, total });
      const sum = [...sizes.values()];
      onProgress(sum.reduce((n, s) => n + s.received, 0), sum.reduce((n, s) => n + s.total, 0));
    });
    const cancel = (): void => void native('requestCancel', { id }).catch(() => undefined);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      await native('fileFetch', { id, url: MODELS_HOME + path, name, limit: 200_000_000 });
    } finally {
      stop();
      signal.removeEventListener('abort', cancel);
    }
    if (sha && bytesToHex(sha256(new Uint8Array(await unpack(await load(name))))) !== sha) {
      await native('fileDelete', { name });
      throw new ModelError('Bộ ngôn ngữ tải về bị hỏng nên đã bị bỏ. Hãy thử lại.');
    }
  }
}

const engine = new TranslateEngine(async (pair) => {
  const parts = await partsOf(pair);
  if (!parts) throw new ModelError('Bộ ngôn ngữ vừa bị xóa. Hãy dịch lại.');
  return Promise.all(parts.map(async (name) => unpack(await load(name))));
});
export async function installedBytes(): Promise<number> {
  return Object.values(await native('fileList', {})).reduce((sum, size) => sum + size, 0);
}
export async function clearModels(): Promise<void> {
  engine.stop();
  for (const name of Object.keys(await native('fileList', {}))) await native('fileDelete', { name });
}

/* ---- Một tab ---- */

export interface TranslateChoices { mode: 'ask' | 'auto' | 'off'; target: Target; always: Source[]; never: Source[] }
interface Host {
  ask: Ask;
  choices(): TranslateChoices;
  show(state: TranslationState): void;
}

let downloads: Promise<unknown> = Promise.resolve();

export class PageTranslation {
  private state = NO_TRANSLATION;
  private running: AbortController | null = null;
  private lateLook = 0;
  private origin = '';
  /** Người dùng đã chọn dịch ở website này: các trang kế tiếp của nó trong cùng tab cũng được dịch. */
  private sticky: { origin: string; source: Source } | null = null;

  constructor(private readonly host: Host) {}

  /** Trang mới vừa bắt đầu. */
  reset(origin: string): void {
    this.origin = origin;
    this.running?.abort();
    this.running = null;
    clearTimeout(this.lateLook);
    this.lateLook = 0;
    this.set(NO_TRANSLATION);
  }
  loaded(): void {
    void this.look().then((found) => {
      if (!found && !this.lateLook) this.lateLook = window.setTimeout(() => void this.look(), LATE_LOOK_MS);
    });
  }

  async open(): Promise<void> {
    if (this.state.status !== 'none') return this.bar(true);
    const { target } = this.host.choices();
    const source = (await this.detect().catch(() => null))?.source ?? null;
    this.set({ ...NO_TRANSLATION, status: 'offer', source: source === target ? null : source, target, bar: true });
  }
  bar(show: boolean): void {
    if (this.state.status !== 'none') this.set({ ...this.state, bar: show });
  }

  async start(source: Source, chosen = true): Promise<void> {
    const { target } = this.host.choices();
    if (source === target) return;
    this.running?.abort();
    const run = (this.running = new AbortController());
    if (chosen) this.sticky = { origin: this.origin, source };
    const update = (changes: Partial<TranslationState>): void => { if (!run.signal.aborted) this.set({ ...this.state, ...changes }); };
    update({ status: 'working', source, target, error: null, progress: 0, bytes: 0, bar: true });
    try {
      if (!canTranslate()) throw new ModelError('Máy này chưa dịch được: cần iOS 16.4 trở lên, hoặc Android System WebView mới hơn.');
      const pairs = pairsFor(source, target);
      if ((await Promise.all(pairs.map((pair) => partsOf(pair)))).some((p) => !p)) {
        update({ status: 'downloading' });
        // Mỗi lúc một lượt tải, để hai tab cần cùng một bộ ngôn ngữ không tải hai lần.
        const work = downloads.then(() => download(pairs, run.signal, (received, total) => update({ progress: total ? Math.min(1, received / total) : 0, bytes: total })));
        downloads = work.catch(() => undefined);
        await work;
        update({ status: 'working' });
      }
      await this.follow(run.signal, pairs, source, target, update);
    } catch (error) {
      if (run.signal.aborted) return;
      console.error('[webcrm] Không dịch được trang:', error);
      update({ status: 'error', bar: true, error: error instanceof ModelError ? error.message : this.state.status === 'downloading' ? 'Mất kết nối khi tải bộ ngôn ngữ, hoặc máy hết chỗ trống. Hãy thử lại.' : 'Không dịch được trang này. Hãy thử lại.' });
      run.abort();
      await this.host.ask('restore').catch(() => undefined);
    }
  }

  async restore(): Promise<void> {
    this.running?.abort();
    this.running = null;
    this.sticky = null;
    await this.host.ask('restore').catch(() => undefined);
    if (this.state.status !== 'none') this.set({ ...this.state, status: 'offer', error: null, progress: 0 });
  }

  /** Dịch tới khi hết chữ, rồi chờ phần mới mà trang nạp thêm. */
  private async follow(signal: AbortSignal, pairs: string[], source: Source, target: Target, update: (changes: Partial<TranslationState>) => void): Promise<void> {
    const { ask } = this.host;
    const gone = new Promise<null>((done) => signal.addEventListener('abort', () => done(null), { once: true }));
    await ask('translate', source, target);
    let failures = 0;
    for (let wait = false; !signal.aborted;) {
      const batch = await Promise.race([ask('next', wait), gone]);
      if (signal.aborted || !batch) return;
      if (!batch.length) {
        wait = true;
        update({ status: 'done' });
        continue;
      }
      wait = false;
      const labels = batch.map(({ html }) => knownLabel(html, source, target));
      const rest = batch.filter((_, i) => labels[i] === null).map(({ html }) => html);
      const answers = !rest.length ? [] : await engine.translate(pairs, rest).catch((error: unknown) => {
        // Một lượt hỏng thì bỏ qua lượt đó; hỏng liên tiếp thì bộ dịch không chạy được trên máy này.
        if (error instanceof ModelError || ++failures >= 2) throw error;
        return rest.map(() => null);
      });
      if (signal.aborted) return;
      if (answers.some((t) => t !== null)) failures = 0;
      const items = batch.map(({ id, html }, i) => {
        if (labels[i]) return { id, html: labels[i] };
        const answer = answers.shift();
        return { id, html: answer ? polish(html, answer) : null };
      });
      await ask('put', items);
    }
  }

  /** Trả về false khi trang chưa có gì để nhận diện. */
  private async look(): Promise<boolean> {
    const { mode, target, always, never } = this.host.choices();
    if (this.state.status !== 'none' || !canTranslate()) return true;
    const { origin } = this;
    const found = await this.detect().catch(() => null);
    if (this.origin !== origin || this.state.status !== 'none') return true;
    if (!found) return false;
    const { source, refuses } = found;
    if (source === target) return true;
    const skip = never.includes(source) || refuses || isSignInPage(origin);
    this.set({ ...NO_TRANSLATION, status: 'offer', source, target, bar: mode !== 'off' && !skip });
    const sticky = this.sticky?.source === source && this.sticky.origin === origin;
    if (sticky || (!skip && (mode === 'auto' || (mode === 'ask' && always.includes(source))))) void this.start(source, false);
    return true;
  }
  private async detect(): Promise<{ source: Source; refuses: boolean } | null> {
    const { lang, text, refuses } = await this.host.ask('probe');
    const source = detectLanguage(lang.slice(0, 50), text.slice(0, 5000));
    return source && { source, refuses: refuses === true };
  }
  private set(state: TranslationState): void {
    this.state = state;
    this.host.show(state);
  }
}
