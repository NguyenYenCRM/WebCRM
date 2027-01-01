import { safeStorage } from 'electron';
import { AI_PROVIDERS, PROVIDER_INFO, type AiProvider, type AiSettings } from '../../../shared/ai';
import { AI_SITES, type AiChoice } from '../../../shared/ai-sites';
import type { SettingsRepository } from '../../database';

const PROVIDER = 'ai.provider';
const CHOICE = 'ai.choice';
const keyOf = (provider: AiProvider): string => `ai.key.${provider}`;
const modelOf = (provider: AiProvider): string => `ai.model.${provider}`;

/** Dịch vụ, mô hình và khóa AI của một hồ sơ. Khóa được mã hóa bằng chuỗi khóa của hệ điều hành và không bao giờ tới giao diện. */
export class AiKeys {
  /** Máy không có nơi cất khóa an toàn thì chỉ giữ ở đây. */
  private memory = new Map<AiProvider, string>();

  constructor(private readonly store: SettingsRepository) {}

  settings(): Omit<AiSettings, 'editable'> {
    const saved = this.store.get<unknown>(PROVIDER, null);
    const provider = AI_PROVIDERS.find((p) => p === saved) ?? 'gemini';
    const model = this.store.get<unknown>(modelOf(provider), null);
    return {
      provider, model: typeof model === 'string' ? model : PROVIDER_INFO[provider].model,
      ready: provider === 'local' ? saved === 'local' : this.key(provider) !== null,
      remembers: safeStorage.isEncryptionAvailable()
    };
  }

  /** AI mở ra trong bảng trợ lý. Ai đã có khóa từ trước thì vẫn dùng khóa. */
  choice(): AiChoice {
    const saved = this.store.get<unknown>(CHOICE, null);
    return [...AI_SITES, 'key' as const].find((c) => c === saved) ?? (this.settings().ready ? 'key' : null);
  }

  setChoice(choice: AiChoice): void {
    if (choice) this.store.set(CHOICE, choice);
    else this.store.reset(CHOICE);
  }

  setProvider(provider: AiProvider): void {
    this.store.set(PROVIDER, provider);
  }

  setModel(model: string): void {
    this.store.set(modelOf(this.settings().provider), model);
  }

  /** null khi chưa có khóa; AI trên máy không cần khóa. */
  key(provider: AiProvider): string | null {
    if (provider === 'local') return '';
    const kept = this.memory.get(provider);
    if (kept) return kept;
    const sealed = this.store.get<unknown>(keyOf(provider), null);
    if (typeof sealed !== 'string') return null;
    try {
      return safeStorage.decryptString(Buffer.from(sealed, 'base64'));
    } catch {
      return null; // Chuỗi khóa của hệ điều hành đã đổi: phải nhập lại.
    }
  }

  save(provider: AiProvider, key: string): void {
    this.memory.set(provider, key);
    if (safeStorage.isEncryptionAvailable()) this.store.set(keyOf(provider), safeStorage.encryptString(key).toString('base64'));
  }

  remove(provider: AiProvider): void {
    this.memory.delete(provider);
    this.store.reset(keyOf(provider));
  }
}
