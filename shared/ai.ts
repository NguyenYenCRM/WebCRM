/** Trợ lý AI: dịch vụ, kiểu dữ liệu và kênh IPC. Preload nạp file này nên nó không được kéo theo thư viện nào. */

export const AI_PROVIDERS = ['gemini', 'openai', 'claude', 'local'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export interface ProviderInfo {
  name: string;
  /** Nơi nhận nội dung, để nói rõ với người dùng. */
  owner: string;
  /** Mô hình dùng khi người dùng chưa chọn; rỗng là lấy mô hình đầu tiên có trên máy. */
  model: string;
  keyPage: string | null;
  cost: string;
  privacy: string;
}

export const PROVIDER_INFO: Record<AiProvider, ProviderInfo> = {
  gemini: {
    name: 'Google Gemini', owner: 'Google', model: 'gemini-3.8-flash', keyPage: 'https://aistudio.google.com/apikey',
    cost: 'Có mức miễn phí, giới hạn số lượt mỗi ngày. Người dùng phải từ 18 tuổi.',
    privacy: 'Ở mức miễn phí, Google có thể dùng nội dung bạn gửi để cải thiện sản phẩm và có người đọc. Đừng gửi trang riêng tư.'
  },
  openai: {
    name: 'ChatGPT (OpenAI)', owner: 'OpenAI', model: 'gpt-6-luna', keyPage: 'https://platform.openai.com/api-keys',
    cost: 'Trả phí theo lượng dùng cho OpenAI. Gói ChatGPT Plus không gồm phần này.',
    privacy: 'Nội dung bạn gửi được chuyển tới OpenAI.'
  },
  claude: {
    name: 'Claude (Anthropic)', owner: 'Anthropic', model: 'claude-opus-5-6', keyPage: 'https://platform.claude.com/settings/keys',
    cost: 'Trả phí theo lượng dùng cho Anthropic. Gói Claude Pro không gồm phần này. Chọn mô hình Haiku để tốn ít nhất.',
    privacy: 'Nội dung bạn gửi được chuyển tới Anthropic.'
  },
  local: {
    name: 'AI trên máy này (Ollama)', owner: 'Ollama trên máy này', model: '', keyPage: 'https://ollama.com/download',
    cost: 'Miễn phí. Cần cài Ollama, tải một mô hình và máy đủ mạnh.',
    privacy: 'WebCRM chỉ gửi nội dung tới Ollama đang chạy trên máy này.'
  }
};

export interface AiSettings {
  provider: AiProvider;
  model: string;
  /** Đã đủ để hỏi: có khóa, hoặc là AI trên máy. */
  ready: boolean;
  /** Máy không có nơi cất khóa an toàn: khóa chỉ được nhớ tới khi tắt ứng dụng. */
  remembers: boolean;
  editable: boolean;
}

export interface AiMessage {
  role: 'user' | 'assistant';
  text: string;
  /** Trang đã được gửi kèm câu hỏi này. */
  page?: { title: string; host: string; cut: boolean };
  /** Đoạn người dùng bôi đen trên trang. */
  quote?: string;
}

export interface AiChat {
  messages: AiMessage[];
  /** Đang chờ hoặc đang nhận câu trả lời. */
  busy: boolean;
  error: string | null;
  /** Đoạn đang chờ được gửi cùng câu hỏi tới. */
  quote: string | null;
}

export const EMPTY_CHAT: AiChat = { messages: [], busy: false, error: null, quote: null };
export const MAX_QUESTION = 20_000;

export const AI_CHANNELS = {
  settings: 'webcrm:ai-settings',
  setProvider: 'webcrm:ai-provider',
  setModel: 'webcrm:ai-model',
  saveKey: 'webcrm:ai-key',
  removeKey: 'webcrm:ai-key-remove',
  models: 'webcrm:ai-models',
  chat: 'webcrm:ai-chat',
  ask: 'webcrm:ai-ask',
  stop: 'webcrm:ai-stop',
  clear: 'webcrm:ai-clear',
  dropQuote: 'webcrm:ai-drop-quote',
  changed: 'webcrm:ai-changed'
} as const;

export interface AiApi {
  ai: {
    settings(): Promise<AiSettings>;
    setProvider(provider: AiProvider): Promise<void>;
    setModel(model: string): Promise<void>;
    /** Thử khóa với dịch vụ rồi mới lưu. Khóa không bao giờ được gửi ngược lại giao diện. */
    saveKey(key: string): Promise<void>;
    removeKey(): Promise<void>;
    models(): Promise<string[]>;
    chat(): Promise<AiChat>;
    /** `withPage`: gửi kèm phần chữ của trang đang mở. */
    ask(question: string, withPage: boolean): Promise<void>;
    stop(): Promise<void>;
    clear(): Promise<void>;
    dropQuote(): Promise<void>;
  };
  onAiChat(listener: (chat: AiChat) => void): () => void;
}
