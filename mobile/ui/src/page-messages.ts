/** Tin nhắn giữa giao diện và mã chạy trong trang (mobile/ui/agent/agent.ts). */
import type { PageItem } from '../../../electron/main/translate/page-script';
import type { FormKind, PageFill, PageForm, PageSubmit } from '../../../shared/page-passwords';

/** Việc nhờ trang làm và chờ trả lời: [tham số, kết quả]. */
export interface AgentCalls {
  read: [[], string];
  probe: [[], { lang: string; text: string; refuses: boolean }];
  translate: [[source: string, target: string], null];
  next: [[wait: boolean], PageItem[] | null];
  put: [[items: { id: number; html: string | null }[]], null];
  restore: [[], null];
}

export type FromPage =
  | { t: 'hello' }
  | { t: 'tokens'; tokens: string[] }
  | { t: 'form'; form: PageForm }
  | { t: 'gone' }
  | { t: 'field'; kind: FormKind; empty: boolean }
  | { t: 'submit'; submit: PageSubmit }
  | { t: 'username'; value: string }
  | { t: 'reply'; id: number; value?: unknown; error?: string };

export type ToPage = { doc: string } & (
  /** `more`: trang gửi thêm tên class và id của mình để hỏi tiếp. Mỗi dòng của css là một quy tắc. */
  | { t: 'hide'; css: string; more: boolean }
  /** Bắt đầu để ý ô đăng nhập. */
  | { t: 'passwords' }
  | { t: 'form'; fill: PageFill | null }
  | { t: 'fill'; fill: PageFill }
  | { t: 'generated'; password: string }
  | { t: 'call'; id: number; name: keyof AgentCalls; args: unknown[] }
);
type Without<T> = T extends unknown ? Omit<T, 'doc'> : never;
export type Command = Without<ToPage>;
