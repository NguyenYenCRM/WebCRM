/**
 * Nhận ra ô đăng nhập trong trang và điền vào đó. Chạy cạnh website ở cả bản máy tính lẫn điện thoại.
 * Trên điện thoại Android mã này nằm chung chỗ với mã của trang, nên không được thêm gì vào các đối tượng có sẵn của trình duyệt.
 */
import type { FormKind, PageField, PageFill, PageForm, PageSubmit } from './page-passwords';

/** Nơi nhận tin từ trang. */
export interface LoginHost {
  form(form: PageForm): Promise<PageFill | null>;
  gone(): void;
  field(field: PageField): void;
  typing(): void;
  submit(submit: PageSubmit): void;
  username(value: string): void;
  zoom(): number;
}
export interface LoginWatcher {
  fill(values: PageFill): void;
  generated(password: string): void;
}

const SCAN_MS = 400;
/** Ô che chữ nhưng không phải mật khẩu đăng nhập: mã thẻ, mã xác nhận. */
const NOT_LOGIN = /cvv|cvc|csc|otp|one-time|card|security.?code|verification/i;
const USER_HINT = /user|login|log-in|signin|sign-in|identifier|account|dang.?nhap|tai.?khoan/i;

type Scope = ParentNode;
interface Login { kind: FormKind; username: HTMLInputElement | null; passwords: HTMLInputElement[] }

const hints = (el: HTMLInputElement): string => `${el.autocomplete} ${el.name} ${el.id}`;
/** Trình duyệt cũ trên điện thoại chưa có checkVisibility. */
function visible(el: HTMLElement, opacity = false): boolean {
  const modern = (el as { checkVisibility?: Element['checkVisibility'] }).checkVisibility;
  if (modern) return modern.call(el, { visibilityProperty: true, opacityProperty: opacity });
  for (let at: HTMLElement | null = el; at && opacity; at = at.parentElement) if (getComputedStyle(at).opacity === '0') return false;
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
}
const shown = (el: HTMLElement): boolean => {
  const { width, height } = el.getBoundingClientRect();
  return width > 8 && height > 8 && visible(el);
};
const last = <T>(list: readonly T[], test: (item: T) => boolean): T | undefined => list.filter(test).pop();
const usable = (el: HTMLInputElement): boolean => !el.disabled && !el.readOnly && shown(el);
const inputs = (scope: Scope): HTMLInputElement[] => [...scope.querySelectorAll('input')];
const isPassword = (el: HTMLInputElement): boolean => el.type === 'password' && !NOT_LOGIN.test(hints(el));
const isText = (el: HTMLInputElement): boolean => ['text', 'email', 'tel'].includes(el.type) && !NOT_LOGIN.test(hints(el));
const isUserField = (el: HTMLInputElement): boolean => isText(el) && (/\b(username|webauthn)\b/.test(el.autocomplete) || USER_HINT.test(hints(el)) || (el.type === 'email' && USER_HINT.test(location.pathname)));

/** Ô mật khẩu do trang đổi thành chữ thường khi người dùng bấm "hiện mật khẩu" vẫn là ô mật khẩu. */
const onceHidden = new WeakSet<HTMLInputElement>();

function read(scope: Scope): Login | null {
  const all = inputs(scope);
  const passwords = all.filter((el) => (isPassword(el) || onceHidden.has(el)) && usable(el));
  for (const el of passwords) onceHidden.add(el);
  if (passwords.length === 0) {
    const username = all.find((el) => isUserField(el) && usable(el)) ?? null;
    return username && { kind: 'username', username, passwords };
  }
  const before = all.slice(0, all.indexOf(passwords[0]!)).filter((el) => isText(el) && !onceHidden.has(el));
  // Trang hai bước thường để sẵn tên đăng nhập trong một ô ẩn.
  const username = last(before, (el) => usable(el) && /\busername\b/.test(el.autocomplete))
    ?? last(before, (el) => usable(el) && (el.type === 'email' || USER_HINT.test(hints(el))))
    ?? last(before, usable)
    ?? last(before, (el) => el.value !== '') ?? null;
  const fresh = passwords.length > 1 || passwords[0]!.autocomplete.includes('new-password');
  return { kind: fresh ? 'new' : 'login', username, passwords };
}

/** Các ô đi cùng nhau: cùng một form, hoặc cùng cây khi trang không dùng form. */
const scopeOf = (el: Element): Scope => (el instanceof HTMLInputElement || el instanceof HTMLButtonElement ? el.form : el.closest('form')) ?? (el.getRootNode() as Document | ShadowRoot);

function findLogin(): Login | null {
  let step: Login | null = null;
  const scopes = new Set(inputs(document).filter((el) => isPassword(el) || onceHidden.has(el) || isUserField(el)).map(scopeOf));
  let fresh: Login | null = null;
  for (const scope of scopes) {
    const login = read(scope);
    if (login?.kind === 'login') return login;
    if (login?.kind === 'new') fresh ??= login;
    else step ??= login;
  }
  return fresh ?? step;
}

/** Các ô nhận mật khẩu mới: bỏ ô "mật khẩu hiện tại" đứng trước. */
function newFields({ passwords }: Login): HTMLInputElement[] {
  const marked = passwords.filter((el) => el.autocomplete.includes('new-password'));
  if (marked.length > 0) return marked;
  if (passwords.length >= 3) return passwords.slice(1);
  if (passwords.length === 2 && (passwords[0]!.autocomplete.includes('current-password') || /old|current|cu\b|hien.?tai/i.test(hints(passwords[0]!)))) return passwords.slice(1);
  return passwords;
}

function typedPassword(login: Login): string {
  if (login.kind === 'login') return login.passwords[0]!.value;
  const fields = newFields(login);
  // Hai ô khác nhau: ô đầu là mật khẩu cũ.
  return fields[fields.length - 1]?.value ?? '';
}

function put(el: HTMLInputElement, value: string): void {
  el.value = value;
  for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
}

function fill(login: Login, { username, password }: PageFill): void {
  if (login.username && username && usable(login.username)) put(login.username, username);
  if (password !== null && login.passwords[0]) put(login.passwords[0], password);
}

/** Theo dõi trang cho tới khi trang đóng. */
export function watchLogins(host: LoginHost): LoginWatcher {
  /** Ô đã được hỏi: mỗi ô chỉ tự điền một lần, để không ghi đè khi người dùng xóa đi gõ lại. */
  const asked = new WeakSet<HTMLInputElement>();
  let reported: FormKind | 'none' | null = null;
  let filling = false;
  let lastScope: Scope | null = null;

  async function scan(): Promise<void> {
    const login = findLogin();
    const field = login?.passwords[0] ?? login?.username;
    const kind = login?.kind ?? 'none';
    if (!login || !field) {
      if (reported !== 'none') host.gone();
      reported = 'none';
      return;
    }
    if (kind === reported && asked.has(field)) return;
    reported = kind;
    asked.add(field);
    const empty = (login.passwords[0]?.value ?? '') === '';
    const form: PageForm = { kind: login.kind, username: login.username?.value ?? '', empty };
    const answer = await host.form(form);
    // Trong lúc chờ, người dùng có thể đã bắt đầu gõ, hoặc ô đã bị giấu đi.
    if (!answer || login.kind !== 'login' || login.passwords[0]!.value !== '' || (login.username?.value ?? '') !== form.username) return;
    if (!visible(login.passwords[0]!, true)) return;
    filling = true;
    fill(login, answer);
    filling = false;
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = (): void => {
    timer ??= setTimeout(() => {
      timer = null;
      void scan().catch(() => undefined);
    }, SCAN_MS);
  };

  // ---- Người dùng thao tác ------------------------------------------------------

  const target = (event: Event): EventTarget | undefined => event.composedPath()[0];

  function report(scope: Scope): void {
    const login = read(scope);
    if (!login) return;
    const username = login.username?.value ?? '';
    if (login.kind === 'username') {
      if (username) host.username(username);
      return;
    }
    const password = typedPassword(login);
    if (password) host.submit({ kind: login.kind, username, password });
  }

  function onClick(event: MouseEvent): void {
    if (!event.isTrusted) return;
    const at = target(event);
    if (at instanceof HTMLInputElement) {
      if (!usable(at)) return;
      const scope = scopeOf(at);
      const login = read(scope);
      if (!login || (at !== login.username && !login.passwords.includes(at))) return;
      lastScope = scope;
      const { left, bottom, width } = at.getBoundingClientRect();
      const zoom = host.zoom();
      const field: PageField = { kind: login.kind === 'new' && at === login.username ? 'username' : login.kind, empty: at.value === '', x: left * zoom, y: bottom * zoom, width: width * zoom };
      host.field(field);
      return;
    }
    // Nhiều trang không dùng form: nút bấm gọi thẳng mã của trang. Nút gửi của form thật đã có sự kiện submit.
    const button = at instanceof Element ? at.closest('button, input, [role="button"], a') : null;
    if (!button || (button instanceof HTMLAnchorElement && !/^(#|javascript:|$)/.test(button.getAttribute('href') ?? ''))) return;
    report(scopeOf(button));
  }

  window.addEventListener('submit', (e) => {
    const form = target(e);
    if (form instanceof HTMLFormElement) report(form);
  }, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('keydown', (e) => {
    const at = target(e);
    if (e.isTrusted && e.key === 'Enter' && at instanceof HTMLInputElement) report(scopeOf(at));
  }, true);
  for (const type of ['input', 'scroll', 'wheel'] as const) window.addEventListener(type, () => { if (!filling) host.typing(); }, { capture: true, passive: true });

  const begin = (): void => {
    void scan().catch(() => undefined);
    new MutationObserver(schedule).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['type', 'class', 'style', 'hidden'] });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
  else begin();
  return {
    fill(values) {
      const login = (lastScope && read(lastScope)) ?? findLogin();
      if (login && login.kind !== 'new') fill(login, values);
    },
    generated(password) {
      const login = (lastScope && read(lastScope)) ?? findLogin();
      if (login?.kind === 'new') for (const el of newFields(login)) put(el, password);
    }
  };
}
