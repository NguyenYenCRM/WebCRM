import type { WebContents } from 'electron';
import { isSignInPage, NO_TRANSLATION, pairsFor, parseLanguages, type Source, type Target, type TranslationState } from '../../../shared/translate';
import type { ModelFiles } from '../../translate/engine';
import type { Preferences } from '../../../shared/settings';
import { isWebUrl } from '../navigation-manager';
import { showsPdf } from '../pdf-viewer';
import { detectLanguage } from './detect';
import { EngineClient } from './engine-client';
import { ModelError, ModelStore } from './model-store';
import { installPageTranslator, type PageItem } from './page-script';
import { knownLabel, polish } from './polish';

/** "Thế giới" riêng của mã dịch trong trang; 999 là của preload, tiện ích dùng các số lớn hơn nhiều. */
const WORLD = 1077;
const INSTALL = `(${installPageTranslator.toString()})()`;
/** Trang dựng bằng JavaScript thường chưa có chữ lúc báo tải xong. */
const LATE_LOOK_MS = 2000;

interface Page {
  state: TranslationState;
  /** Hủy khi trang rời đi hoặc người dùng bấm Xem bản gốc. */
  run: AbortController | null;
  /** Người dùng đã chọn dịch ở website này: các trang kế tiếp của nó trong cùng tab cũng được dịch. */
  sticky: { origin: string; source: Source } | null;
  lateLook: NodeJS.Timeout | null;
  onChange(): void;
  prefs(): Preferences;
}

const originOf = (url: string): string => (URL.canParse(url) ? new URL(url).origin : '');

/** Dịch trang của từng tab. Chữ trên trang không rời khỏi máy; mạng chỉ dùng để tải bộ ngôn ngữ. */
export class TranslateService {
  readonly models: ModelStore;
  private engine = new EngineClient();
  private pages = new Map<number, Page>();
  private downloads: Promise<unknown> = Promise.resolve();

  constructor(folder: string) {
    this.models = new ModelStore(folder);
  }

  watch(contents: WebContents, prefs: () => Preferences, onChange: () => void): void {
    const { id } = contents;
    const page: Page = { state: NO_TRANSLATION, run: null, sticky: null, lateLook: null, prefs, onChange };
    this.pages.set(id, page);
    const reset = (): void => {
      page.run?.abort();
      page.run = null;
      if (page.lateLook) clearTimeout(page.lateLook);
      page.lateLook = null;
    };
    contents.on('did-navigate', () => {
      reset();
      this.set(page, NO_TRANSLATION);
    });
    contents.on('did-stop-loading', () => {
      void this.look(contents, page).then((found) => {
        if (found || page.lateLook || contents.isDestroyed()) return;
        page.lateLook = setTimeout(() => void this.look(contents, page), LATE_LOOK_MS);
      });
    });
    contents.once('destroyed', () => {
      reset();
      this.pages.delete(id);
    });
  }

  state(contents: WebContents): TranslationState {
    return this.pages.get(contents.id)?.state ?? NO_TRANSLATION;
  }

  /** `source` null: nhận diện lại; không nhận ra thì hỏi người dùng. */
  async open(contents: WebContents): Promise<void> {
    const page = this.pages.get(contents.id);
    if (!page || !translatable(contents)) return;
    if (page.state.status !== 'none') return this.showBar(contents, true);
    const source = (await this.detect(contents).catch(() => null))?.source ?? null;
    this.set(page, { ...NO_TRANSLATION, status: 'offer', source: source === page.prefs()['translate.target'] ? null : source, target: page.prefs()['translate.target'], bar: true });
  }

  showBar(contents: WebContents, show: boolean): void {
    const page = this.pages.get(contents.id);
    if (page && page.state.status !== 'none') this.set(page, { ...page.state, bar: show });
  }

  /** `chosen`: người dùng tự bấm, khác với tự dịch theo cài đặt. */
  async start(contents: WebContents, source: Source, chosen = true): Promise<void> {
    const page = this.pages.get(contents.id);
    const target = page?.prefs()['translate.target'];
    if (!page || !target || source === target || !translatable(contents)) return;
    page.run?.abort();
    const run = (page.run = new AbortController());
    if (chosen) page.sticky = { origin: originOf(contents.getURL()), source };
    const update = (changes: Partial<TranslationState>): void => {
      if (!run.signal.aborted) this.set(page, { ...page.state, ...changes });
    };
    const pairs = pairsFor(source, target);
    update({ status: 'working', source, target, error: null, progress: 0, bytes: 0, bar: true });
    try {
      if (!pairs.every((pair) => this.models.find(pair))) {
        update({ status: 'downloading' });
        await this.download(pairs, run.signal, (received, total) => {
          const progress = total ? Math.min(1, received / total) : 0;
          if (total !== page.state.bytes || progress - page.state.progress >= 0.01) update({ progress, bytes: total });
        });
        update({ status: 'working' });
      }
      await this.follow(contents, run.signal, source, target, update);
    } catch (error) {
      if (run.signal.aborted) return;
      console.error('[webcrm] Không dịch được trang:', error);
      const text = error instanceof ModelError ? error.message
        : (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'Ổ đĩa đã đầy nên không lưu được bộ ngôn ngữ.'
          : page.state.status === 'downloading' ? 'Mất kết nối khi tải bộ ngôn ngữ. Hãy thử lại.' : 'Không dịch được trang này. Hãy thử lại.';
      update({ status: 'error', error: text, bar: true });
      run.abort();
      await execute(contents, 'globalThis.webcrmTranslator?.restore()').catch(() => undefined);
    }
  }

  async restore(contents: WebContents): Promise<void> {
    const page = this.pages.get(contents.id);
    if (!page) return;
    page.run?.abort();
    page.run = null;
    page.sticky = null;
    await execute(contents, 'globalThis.webcrmTranslator?.restore()').catch(() => undefined);
    if (page.state.status !== 'none') this.set(page, { ...page.state, status: 'offer', error: null, progress: 0 });
  }

  async clear(): Promise<void> {
    this.engine.stop();
    await this.models.clear();
  }

  /** Mỗi lúc một lượt tải, để hai tab cần cùng một bộ ngôn ngữ không tải hai lần. */
  private download(pairs: string[], signal: AbortSignal, onProgress: (received: number, total: number) => void): Promise<void> {
    const work = this.downloads.then(() => {
      signal.throwIfAborted();
      return this.models.fetch(pairs, signal, onProgress);
    });
    this.downloads = work.catch(() => undefined);
    return work;
  }

  /** Dịch tới khi hết chữ, rồi chờ phần mới mà trang nạp thêm. */
  private async follow(contents: WebContents, signal: AbortSignal, source: Source, target: Target, update: (changes: Partial<TranslationState>) => void): Promise<void> {
    const pairs = pairsFor(source, target);
    const gone = new Promise<null>((done) => signal.addEventListener('abort', () => done(null), { once: true }));
    const ask = (code: string): Promise<unknown> => Promise.race([execute(contents, code), gone]);
    await ask(`${INSTALL}; webcrmTranslator.start(${JSON.stringify(source)}, ${JSON.stringify(target)})`);
    let failures = 0;
    for (let wait = false; !signal.aborted;) {
      const batch = readBatch(await ask(`webcrmTranslator.next(${wait})`));
      if (signal.aborted || !batch) return;
      if (!batch.length) {
        wait = true;
        update({ status: 'done' });
        continue;
      }
      wait = false;
      const models = pairs.map((pair) => this.models.find(pair)).filter((m): m is ModelFiles => m !== null);
      if (models.length !== pairs.length) throw new ModelError('Bộ ngôn ngữ vừa bị xóa. Hãy dịch lại.');
      const labels = batch.map(({ html }) => knownLabel(html, source, target));
      const rest = batch.filter((_, i) => labels[i] === null).map(({ html }) => html);
      const answers = !rest.length ? [] : await this.engine.translate(models, rest).catch((error: unknown) => {
        // Một lượt hỏng thì bỏ qua lượt đó; hỏng liên tiếp thì bộ dịch không chạy được trên máy này.
        if (++failures >= 2) throw error;
        return rest.map(() => null);
      });
      if (signal.aborted) return;
      if (answers.some((t) => t !== null)) failures = 0;
      const texts = batch.map(({ html }, i) => {
        if (labels[i]) return labels[i];
        const answer = answers.shift();
        return answer ? polish(html, answer) : null;
      });
      await ask(`webcrmTranslator.put(${JSON.stringify(batch.map(({ id }, i) => ({ id, html: texts[i] ?? null })))})`);
    }
  }

  /** Nhận diện ngôn ngữ của trang vừa mở. Trả về false khi trang chưa có gì để nhận diện. */
  private async look(contents: WebContents, page: Page): Promise<boolean> {
    if (page.state.status !== 'none' || !translatable(contents)) return true;
    const url = contents.getURL();
    const found = await this.detect(contents).catch(() => null);
    if (contents.isDestroyed() || contents.getURL() !== url || page.state.status !== 'none') return true;
    if (!found) return false;
    const { source } = found;
    const refuses = found.refuses || isSignInPage(url);
    const prefs = page.prefs();
    const target = prefs['translate.target'];
    if (source === target) return true;
    const never = parseLanguages(prefs['translate.never']).includes(source);
    this.set(page, { ...NO_TRANSLATION, status: 'offer', source, target, bar: prefs['translate.mode'] !== 'off' && !never && !refuses });
    const sticky = page.sticky?.source === source && page.sticky.origin === originOf(url);
    const auto = prefs['translate.mode'] === 'auto' || (prefs['translate.mode'] === 'ask' && parseLanguages(prefs['translate.always']).includes(source));
    if (sticky || (auto && !never && !refuses)) void this.start(contents, source, false);
    return true;
  }

  /** `refuses`: trang xin trình duyệt đừng tự dịch. Khi đó WebCRM không hỏi, nhưng nút dịch vẫn dùng được. */
  private async detect(contents: WebContents): Promise<{ source: Source; refuses: boolean } | null> {
    // Trang lấy lại từ bộ nhớ khi bấm Quay lại có thể vẫn đang mang bản dịch cũ.
    const answer = (await execute(contents, `${INSTALL}; webcrmTranslator.restore(); webcrmTranslator.probe()`)) as Record<string, unknown> | null;
    if (!answer) return null;
    const source = detectLanguage(String(answer['lang'] ?? '').slice(0, 50), String(answer['text'] ?? '').slice(0, 5000));
    return source && { source, refuses: answer['refuses'] === true };
  }

  private set(page: Page, state: TranslationState): void {
    page.state = state;
    page.onChange();
  }
}

const execute = (contents: WebContents, code: string): Promise<unknown> =>
  contents.isDestroyed() ? Promise.resolve(null) : contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);

export const translatable = (contents: WebContents): boolean => !contents.isDestroyed() && isWebUrl(contents.getURL()) && !showsPdf(contents);

function readBatch(value: unknown): PageItem[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((i): i is PageItem => typeof i === 'object' && i !== null && Number.isInteger(i.id) && typeof i.html === 'string');
}
