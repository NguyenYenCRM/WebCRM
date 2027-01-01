/** Đường dây tới trang web trong từng tab: chuyển lệnh, ghép câu trả lời, và giữ phần đăng nhập, bản dịch của tab đó. */
import { native, send } from './native';
import type { AgentCalls, Command, FromPage } from './page-messages';
import { LoginTracker, type PasswordBar, type Vault } from './passwords';
import { PageTranslation, type TranslateChoices } from './translate';
import { adsBlockedOn, loadHiding } from './ads';
import { NO_TRANSLATION, type TranslationState } from '../../../shared/translate';

export interface PageBars { passwords: PasswordBar | null; translation: TranslationState }
export const NO_BARS: PageBars = { passwords: null, translation: NO_TRANSLATION };
const CALL_MS = 15_000;

interface Host {
  vault(): Vault;
  changeVault(vault: Vault): void;
  passwordsOn(): boolean;
  ads(): { blockAds: boolean; adsAllowed: string[] };
  translate(): TranslateChoices;
  loading(tab: string): boolean;
  show(tab: string, bars: PageBars): void;
}
interface Waiting { resolve(value: unknown): void; reject(error: Error): void; timer: number }

export class PageLink {
  private doc = '';
  private url = '';
  private bars = NO_BARS;
  private lastId = 0;
  private waiting = new Map<number, Waiting>();
  readonly logins: LoginTracker;
  readonly translation: PageTranslation;

  constructor(private readonly tab: string, isPrivate: boolean, private readonly host: Host) {
    this.logins = new LoginTracker({
      isPrivate, vault: () => host.vault(), change: (v) => host.changeVault(v), on: () => host.passwordsOn(), loading: () => host.loading(tab),
      show: (passwords) => this.show({ passwords }), reply: (message) => this.post(message)
    });
    this.translation = new PageTranslation({ ask: (name, ...args) => this.ask(name, ...args), choices: () => host.translate(), show: (translation) => this.show({ translation }) });
  }

  get ready(): boolean {
    return this.doc !== '';
  }

  receive(doc: string, origin: string, url: string, message: FromPage): void {
    if (message.t === 'hello') {
      this.drop('Trang đã đổi');
      this.doc = doc;
      this.url = url;
      this.translation.reset(origin);
      // Câu hỏi lưu mật khẩu còn hiện sau khi trang chuyển; gợi ý chọn tài khoản thì không.
      if (this.bars.passwords?.kind !== 'save') this.show({ passwords: null });
      if (this.host.passwordsOn()) this.post({ t: 'passwords' });
      void this.hide();
    }
    // Tin đến muộn của trang đã rời đi.
    if (doc !== this.doc) return;
    if (message.t === 'reply') {
      const call = this.waiting.get(message.id);
      this.waiting.delete(message.id);
      if (!call) return;
      clearTimeout(call.timer);
      if (message.error === undefined) call.resolve(message.value);
      else call.reject(new Error(message.error));
    } else if (message.t === 'tokens') void this.hide(message.tokens);
    else this.logins.receive(origin, message);
  }

  /** `next` có thể phải chờ rất lâu tới khi trang có chữ mới, nên không đặt giờ. */
  ask<K extends keyof AgentCalls>(name: K, ...args: AgentCalls[K][0]): Promise<AgentCalls[K][1]> {
    if (!this.doc) return Promise.reject(new Error('Trang này chưa sẵn sàng. Hãy tải lại trang rồi thử lại.'));
    const id = ++this.lastId;
    return new Promise((resolve, reject) => {
      const timer = name === 'next' ? 0 : window.setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error('Trang không trả lời. Hãy thử lại.'));
      }, CALL_MS);
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      this.post({ t: 'call', id, name, args });
    });
  }

  closeBar(): void {
    this.show({ passwords: null });
  }
  dispose(): void {
    this.drop('Tab đã đóng');
    this.logins.dispose();
    this.translation.reset('');
  }

  private async hide(tokens?: string[]): Promise<void> {
    if (!adsBlockedOn(this.url, this.host.ads())) return;
    const { doc, url } = this;
    const rules = await loadHiding();
    if (!rules || doc !== this.doc) return;
    const site = new URL(url).hostname;
    if (!tokens) return this.post({ t: 'hide', ...rules.start(site) });
    const css = rules.for(site, tokens);
    if (css) this.post({ t: 'hide', css, more: true });
  }
  private post(command: Command): void {
    send('pagePost', { id: this.tab, doc: this.doc, text: JSON.stringify({ ...command, doc: this.doc }) });
  }
  private drop(reason: string): void {
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(new Error(reason));
    }
    this.waiting.clear();
  }
  private show(changes: Partial<PageBars>): void {
    this.bars = { ...this.bars, ...changes };
    this.host.show(this.tab, this.bars);
  }
}

/** Mã chạy trong mọi trang được mở từ lúc này. */
export function sendPageScripts(agent: string, youtube: string, ads: { blockAds: boolean; adsAllowed: string[] }): Promise<null> {
  const skip = ads.adsAllowed.some((s) => /(^|\.)youtube(-nocookie)?\.com$/.test(s));
  const page = ads.blockAds && !skip ? `if (/(^|\\.)youtube(-nocookie)?\\.com$/.test(location.hostname)) {${youtube}}` : '';
  return native('pageScripts', { agent, page });
}
