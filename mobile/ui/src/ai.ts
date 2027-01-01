/** Trợ lý AI trên điện thoại: cùng lõi với bản máy tính, khóa nằm trong kho mã hóa của máy. */
import { Assistant } from '../../../electron/main/ai/assistant';
import { pageText, type PageText } from '../../../electron/main/ai/page-text';
import { AiClient } from '../../../electron/main/ai/providers';
import { AI_PROVIDERS, PROVIDER_INFO, type AiChat, type AiProvider, type AiSettings } from '../../../shared/ai';
import { nativeFetch } from './http';
import { native } from './native';

/** Điện thoại không chạy được Ollama. */
export const PHONE_PROVIDERS = AI_PROVIDERS.filter((p): p is Exclude<AiProvider, 'local'> => p !== 'local');
const CHECK_MS = 20_000;

interface Saved { provider: AiProvider | null; models: Partial<Record<AiProvider, string>>; keys: Partial<Record<AiProvider, string>> }
const words = (value: unknown): Partial<Record<AiProvider, string>> =>
  Object.fromEntries(Object.entries(typeof value === 'object' && value !== null ? value : {}).filter(([k, v]) => PHONE_PROVIDERS.some((p) => p === k) && typeof v === 'string'));

export class PhoneAi {
  private saved: Saved = { provider: null, models: {}, keys: {} };
  readonly client = new AiClient((url, init) => nativeFetch(url, init, init.method === 'POST'), true);
  readonly chat: Assistant;

  constructor(private readonly host: { settings(settings: AiSettings): void; chat(chat: AiChat): void }) {
    this.chat = new Assistant(this.client, this, (chat) => host.chat(chat));
  }

  async open(): Promise<void> {
    const text = await native('secretRead', { name: 'ai' }).catch(() => null);
    try {
      const raw = JSON.parse(text ?? '{}') as Partial<Saved>;
      this.saved = { provider: PHONE_PROVIDERS.find((p) => p === raw.provider) ?? null, models: words(raw.models), keys: words(raw.keys) };
    } catch {
      // File hỏng: coi như chưa có khóa.
    }
    this.host.settings(this.settings());
  }

  settings(): AiSettings {
    const provider = this.saved.provider ?? 'gemini';
    return { provider, model: this.saved.models[provider] ?? PROVIDER_INFO[provider].model, ready: this.key(provider) !== null, remembers: true, editable: true };
  }
  key(provider: AiProvider): string | null {
    return this.saved.keys[provider] || null;
  }

  setProvider(provider: AiProvider): Promise<void> {
    return this.save({ provider });
  }
  setModel(model: string): Promise<void> {
    return this.save({ models: { ...this.saved.models, [this.settings().provider]: model } });
  }
  /** Thử khóa với dịch vụ rồi mới lưu. */
  async saveKey(text: string): Promise<void> {
    const key = text.trim();
    if (!/^[\x21-\x7e]{8,1000}$/.test(key)) throw new Error('Khóa này không đúng dạng. Hãy chép lại cả khóa.');
    const { provider } = this.settings();
    await this.client.models(provider, key, AbortSignal.timeout(CHECK_MS));
    await this.save({ provider, keys: { ...this.saved.keys, [provider]: key } });
  }
  removeKey(): Promise<void> {
    const { [this.settings().provider]: _, ...keys } = this.saved.keys;
    return this.save({ keys });
  }
  models(): Promise<string[]> {
    const { provider } = this.settings();
    const key = this.key(provider);
    return key === null ? Promise.resolve([]) : this.client.models(provider, key, AbortSignal.timeout(CHECK_MS));
  }
  ask(question: string, page: { title: string; url: string; read(): Promise<string> } | null): Promise<void> {
    return this.chat.ask(question, page && (async (limit): Promise<PageText> => pageText(await page.read(), page.title, page.url, limit)));
  }

  private async save(changes: Partial<Saved>): Promise<void> {
    this.saved = { ...this.saved, ...changes };
    this.host.settings(this.settings());
    await native('secretWrite', { name: 'ai', text: JSON.stringify(this.saved) }).catch(() => { throw new Error('Máy này không cất được khóa an toàn, nên bạn phải nhập lại sau khi tắt WebCRM.'); });
  }
}
