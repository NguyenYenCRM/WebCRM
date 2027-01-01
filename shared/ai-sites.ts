/** Các trang AI chính thức mà người dùng mở và đăng nhập bằng tài khoản của mình. File này không được kéo theo thư viện nào. */

export const AI_SITES = ['chatgpt', 'claude', 'copilot', 'gemini'] as const;
export type AiSite = (typeof AI_SITES)[number];

export interface AiSiteInfo {
  name: string;
  owner: string;
  url: string;
  /** Cách đăng nhập nên dùng trong WebCRM: Google có thể từ chối mọi trình duyệt dựng trên Electron. */
  signIn: string;
}

export const AI_SITE_INFO: Record<AiSite, AiSiteInfo> = {
  chatgpt: {
    name: 'ChatGPT', owner: 'OpenAI', url: 'https://chatgpt.com/',
    signIn: 'Đăng nhập bằng email, Microsoft hoặc Apple.'
  },
  claude: {
    name: 'Claude', owner: 'Anthropic', url: 'https://claude.ai/',
    signIn: 'Nhập email của bạn, kể cả Gmail. Claude gửi một liên kết tới hộp thư; nếu liên kết hiện ra mã thì nhập mã đó vào đây.'
  },
  copilot: {
    name: 'Copilot', owner: 'Microsoft', url: 'https://copilot.microsoft.com/',
    signIn: 'Đăng nhập bằng tài khoản Microsoft hoặc Apple.'
  },
  gemini: {
    name: 'Gemini', owner: 'Google', url: 'https://gemini.google.com/app',
    signIn: 'Chỉ nhận tài khoản Google, và Google có thể không cho đăng nhập trong WebCRM.'
  }
};
export const GOOGLE_NOTE = 'Nút đăng nhập bằng Google có thể bị Google chặn trong WebCRM. Khi đó hãy chọn cách khác ở trên.';

/** `key`: hỏi thẳng trong WebCRM bằng khóa API, xem shared/ai.ts. null: chưa chọn. */
export type AiChoice = AiSite | 'key' | null;

export interface AiSiteState {
  choice: AiChoice;
  loading: boolean;
  /** Trang không mở được. */
  error: string | null;
}
export const NO_AI_SITE: AiSiteState = { choice: null, loading: false, error: null };

/** Chỗ dành cho trang AI trong bảng, tính theo cửa sổ. */
export interface PanelBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const AI_SITE_CHANNELS = {
  state: 'webcrm:ai-site',
  choose: 'webcrm:ai-site-choose',
  place: 'webcrm:ai-site-place',
  command: 'webcrm:ai-site-command',
  copy: 'webcrm:ai-site-copy',
  changed: 'webcrm:ai-site-changed'
} as const;
export const AI_SITE_COMMANDS = ['reload', 'open-tab'] as const;
export type AiSiteCommand = (typeof AI_SITE_COMMANDS)[number];

export interface AiSiteApi {
  aiSite: {
    state(): Promise<AiSiteState>;
    /** null: quay lại danh sách. */
    choose(choice: AiChoice): Promise<void>;
    /** null: bảng đã đóng, trang được giấu đi nhưng còn nguyên. */
    place(bounds: PanelBounds | null): Promise<void>;
    command(command: AiSiteCommand): Promise<void>;
    /** Chép đoạn đã chọn, hoặc trang đang mở, để người dùng tự dán. WebCRM không gõ hay bấm gì trên trang AI. */
    copy(): Promise<void>;
  };
  onAiSite(listener: (state: AiSiteState) => void): () => void;
}
