import Anthropic from '@anthropic-ai/sdk';
import type { AiProvider } from '../../../shared/ai';
import { sseData } from './sse';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
export interface Turn {
  role: 'user' | 'assistant';
  content: string;
}
export interface Request {
  key: string;
  model: string;
  system: string;
  turns: Turn[];
  signal: AbortSignal;
  onText: (piece: string) => void;
}

/** Lỗi đã có lời giải thích cho người dùng. */
export class AiError extends Error {}

/** Gemini, OpenAI và Ollama nhận cùng một kiểu yêu cầu; Claude dùng thư viện của Anthropic. */
const OPENAI_STYLE: Record<Exclude<AiProvider, 'claude'>, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  openai: 'https://api.openai.com/v1',
  local: 'http://127.0.0.1:11434/v1'
};
const CLAUDE = 'https://api.anthropic.com';

/** Các mô hình Claude nhận mức suy nghĩ và tự chuyển sang mô hình khác khi từ chối nhầm. */
const CLAUDE_NEW = new Set(['claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-fable-5-2', 'claude-fable-5-1']);
const MAX_ANSWER = 16_000;
const NO_NETWORK = 'Không kết nối được tới dịch vụ AI. Hãy kiểm tra mạng.';
const timedOut = (signal: AbortSignal): boolean => signal.aborted && (signal.reason as Error | undefined)?.name === 'TimeoutError';

export class AiClient {
  /** `inBrowser`: trên điện thoại giao diện giữ khóa của chính người dùng, nên được gọi Claude thẳng từ đó. */
  constructor(private readonly fetch: Fetch, private readonly inBrowser = false) {}

  async models(provider: AiProvider, key: string, signal: AbortSignal): Promise<string[]> {
    if (provider === 'claude') {
      const ids: string[] = [];
      try {
        for await (const { id } of this.claude(key).models.list({ limit: 100 }, { signal })) ids.push(id);
      } catch (error) {
        throw timedOut(signal) ? new AiError(NO_NETWORK) : claudeError(error);
      }
      return ids;
    }
    const response = await this.send(provider, key, '/models', { signal });
    const body = (await response.json().catch(() => null)) as { data?: unknown } | null;
    const ids = (Array.isArray(body?.data) ? body.data : []).flatMap((m: { id?: unknown }) => (typeof m?.id === 'string' ? [m.id.replace(/^models\//, '')] : []));
    return chatModels(provider, ids);
  }

  async answer(provider: AiProvider, request: Request): Promise<void> {
    if (provider === 'claude') return this.answerClaude(request);
    const { key, model, system, turns, signal, onText } = request;
    const response = await this.send(provider, key, '/chat/completions', {
      method: 'POST', signal, body: JSON.stringify({ model, stream: true, messages: [{ role: 'system', content: system }, ...turns] })
    });
    if (!response.body) throw new AiError('Dịch vụ AI không trả lời. Hãy thử lại.');
    let reason: string | null = null;
    for await (const data of sseData(response.body)) {
      if (data === '[DONE]') break;
      const part = JSON.parse(data) as { error?: { message?: string }; choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[] };
      if (part.error) throw new AiError('Dịch vụ AI gặp lỗi khi đang trả lời. Hãy thử lại.');
      const choice = part.choices?.[0];
      if (choice?.delta?.content) onText(choice.delta.content);
      reason = choice?.finish_reason ?? reason;
    }
    finished(reason);
  }

  private async send(provider: Exclude<AiProvider, 'claude'>, key: string, path: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetch(OPENAI_STYLE[provider] + path, {
        ...init, headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }
      });
    } catch (error) {
      if (init.signal?.aborted && !timedOut(init.signal)) throw error;
      throw new AiError(provider === 'local'
        ? 'Không thấy Ollama trên máy này. Hãy cài và mở Ollama rồi thử lại.'
        : NO_NETWORK);
    }
    if (!response.ok) throw httpError(response.status, await response.text().catch(() => ''));
    return response;
  }

  private claude(key: string): Anthropic {
    return new Anthropic({ apiKey: key, authToken: null, baseURL: CLAUDE, dangerouslyAllowBrowser: this.inBrowser, fetch: (url, init) => this.fetch(String(url), init as RequestInit) });
  }

  private async answerClaude({ key, model, system, turns, signal, onText }: Request): Promise<void> {
    const params = { model, max_tokens: MAX_ANSWER, system, messages: turns };
    try {
      const { beta } = this.claude(key);
      const stream = CLAUDE_NEW.has(model)
        ? beta.messages.stream({ ...params, output_config: { effort: 'low' }, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal })
        : beta.messages.stream(params, { signal });
      stream.on('text', onText);
      finished((await stream.finalMessage()).stop_reason);
    } catch (error) {
      throw claudeError(error);
    }
  }
}

function finished(reason: string | null): void {
  if (reason === 'length' || reason === 'max_tokens') throw new AiError('Câu trả lời quá dài nên bị cắt ở đây.');
  if (reason === 'refusal' || reason === 'content_filter') throw new AiError('Dịch vụ AI từ chối trả lời câu này.');
}

/** Bỏ các mô hình tạo ảnh, giọng nói, tìm kiếm: chúng không trò chuyện được. */
export function chatModels(provider: AiProvider, ids: string[]): string[] {
  if (provider === 'local') return ids;
  const family = provider === 'gemini' ? /^gemini-/ : /^(gpt-|chat-latest|o\d)/;
  return ids.filter((id) => family.test(id) && !/image|audio|tts|live|embedding|realtime|transcribe|search|robotics|computer|codex|instruct|omni/.test(id)).sort().reverse();
}

export function httpError(status: number, body: string): AiError {
  if (status === 401 || status === 403 || (status === 400 && /api[ _]key/i.test(body))) return new AiError('Khóa không đúng hoặc đã bị thu hồi. Hãy nhập lại khóa trong Cài đặt, Trợ lý AI.');
  if (status === 402) return new AiError('Tài khoản AI của bạn đã hết tiền.');
  if (status === 429) return new AiError('Đã hết lượt miễn phí, hết tiền trong tài khoản, hoặc hỏi quá nhanh. Hãy đợi một lúc rồi thử lại.');
  if (status === 404) return new AiError('Dịch vụ không có mô hình này. Hãy chọn mô hình khác trong Cài đặt, Trợ lý AI.');
  if (status === 413 || (status === 400 && /context|too long|token/i.test(body))) return new AiError('Nội dung quá dài với mô hình này. Hãy bắt đầu cuộc trò chuyện mới.');
  if (status >= 500) return new AiError('Dịch vụ AI đang quá tải hoặc gặp sự cố. Hãy thử lại sau.');
  return new AiError(`Dịch vụ AI không nhận yêu cầu này (mã ${status}).`);
}

function claudeError(error: unknown): unknown {
  if (error instanceof Anthropic.APIUserAbortError || error instanceof AiError) return error;
  if (error instanceof Anthropic.APIConnectionError) return new AiError(NO_NETWORK);
  if (error instanceof Anthropic.APIError) {
    // Anthropic báo hết tiền bằng mã 400.
    if (/credit balance/i.test(error.message)) return httpError(402, '');
    return httpError(typeof error.status === 'number' ? error.status : 500, error.message);
  }
  return error;
}
