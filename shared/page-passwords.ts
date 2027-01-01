/**
 * Tin nhắn giữa main và phần chạy cạnh website (electron/preload/page.ts).
 * File riêng: preload trong sandbox phải là một file duy nhất, nên không được dùng chung mã với preload của giao diện.
 */
export const PAGE = {
  /** Trang → main. Main tự lấy địa chỉ từ khung gửi, không tin địa chỉ do trang đưa. */
  form: 'webcrm-page:form',
  gone: 'webcrm-page:gone',
  field: 'webcrm-page:field',
  typing: 'webcrm-page:typing',
  submit: 'webcrm-page:submit',
  username: 'webcrm-page:username',
  /** Main → trang. */
  fill: 'webcrm-page:fill',
  generated: 'webcrm-page:generated'
} as const;

/** login: đăng nhập; new: đăng ký hoặc đổi mật khẩu; username: bước chỉ hỏi tên đăng nhập. */
export const FORM_KINDS = ['login', 'new', 'username'] as const;
export type FormKind = (typeof FORM_KINDS)[number];

export interface PageForm { kind: FormKind; username: string; empty: boolean }
export interface PageField { kind: FormKind; empty: boolean; x: number; y: number; width: number }
export interface PageSubmit { kind: FormKind; username: string; password: string }
export interface PageFill { username: string; password: string | null }
