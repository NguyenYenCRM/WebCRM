/** Mật khẩu đã lưu và việc nhận ra lúc đăng nhập, cùng quy tắc với bản máy tính. Chỉ nằm trong kho mã hóa của máy này. */
import type { CsvEntry } from '../../../electron/main/passwords/csv';
import { generatePassword, isSecure, match } from '../../../electron/main/passwords/rules';
import type { FormKind, PageFill, PageForm, PageSubmit } from '../../../shared/page-passwords';
import type { FromPage } from './page-messages';
import { newId } from './model';

export interface Login { id: string; origin: string; username: string; password: string; used: number }
export interface Vault { logins: Login[]; never: string[] }
export const EMPTY_VAULT: Vault = { logins: [], never: [] };
const MAX_LOGINS = 5000;
export const MAX_PASSWORD = 1000;

export const webOrigin = (address: string): string | null => {
  try {
    const { origin, protocol } = new URL(address);
    return /^https?:$/.test(protocol) ? origin : null;
  } catch {
    return null;
  }
};

export function readVault(text: string | null): Vault {
  if (!text) return EMPTY_VAULT;
  const raw = JSON.parse(text) as Partial<Vault>;
  const logins = (Array.isArray(raw.logins) ? raw.logins : []).filter((l) => webOrigin(String(l?.origin)) === l?.origin && typeof l.id === 'string' && typeof l.username === 'string' && typeof l.password === 'string' && l.password);
  return { logins: logins.map((l) => ({ ...l, used: Number(l.used) || 0 })), never: (Array.isArray(raw.never) ? raw.never : []).filter((o) => webOrigin(String(o)) === o) };
}

/** Mới dùng gần nhất đứng trước. */
const sorted = (logins: Login[]): Login[] => [...logins].sort((a, b) => b.used - a.used).slice(0, MAX_LOGINS);
export const putLogin = (vault: Vault, login: Omit<Login, 'id'> & { id?: string | undefined }): Vault => {
  const old = vault.logins.find((l) => (login.id ? l.id === login.id : l.origin === login.origin && l.username === login.username));
  return { ...vault, logins: sorted([{ ...login, id: old?.id ?? newId() }, ...vault.logins.filter((l) => l !== old)]) };
};
export const touch = (vault: Vault, id: string): Vault => ({ ...vault, logins: sorted(vault.logins.map((l) => (l.id === id ? { ...l, used: Date.now() } : l))) });

/** Tài khoản đã có được giữ nguyên, kể cả khi mật khẩu trong file khác. */
export function importLogins(vault: Vault, entries: CsvEntry[]): { vault: Vault; added: number; skipped: number } {
  const known = new Set(vault.logins.map((l) => `${l.origin}\n${l.username}`));
  const fresh: Login[] = [];
  let skipped = 0;
  for (const { url, username, password } of entries) {
    const origin = webOrigin(url.trim());
    const key = `${origin}\n${username}`;
    if (!origin || !password || password.length > MAX_PASSWORD) skipped++;
    else if (!known.has(key)) {
      known.add(key);
      fresh.push({ id: newId(), origin, username, password, used: 0 });
    }
  }
  return { vault: { ...vault, logins: sorted([...vault.logins, ...fresh]) }, added: fresh.length, skipped };
}

/* ---- Trang đang mở ---- */

const TICK_MS = 700;
/** Quá khoảng này mà trang vẫn còn ô mật khẩu thì coi như đăng nhập không thành. */
const WAIT_TICKS = 85;
/** Trang đổi mật khẩu thường giữ nguyên form sau khi xong. */
const NEW_TICKS = 5;
const STABLE_TICKS = 2;
const USERNAME_MS = 5 * 60_000;
const MAX_USERNAME = 500;

export interface Offer { kind: 'save'; origin: string; username: string; password: string; update: boolean }
export interface Choice { kind: 'choose'; origin: string; logins: Login[] }
export interface Suggest { kind: 'generate'; origin: string }
export type PasswordBar = Offer | Choice | Suggest;

interface Host {
  vault(): Vault;
  change(vault: Vault): void;
  on(): boolean;
  isPrivate: boolean;
  loading(): boolean;
  show(bar: PasswordBar | null): void;
  reply(message: { t: 'form'; fill: PageFill | null } | { t: 'fill'; fill: PageFill } | { t: 'generated'; password: string }): void;
}
interface Candidate extends PageSubmit { origin: string; ticks: number; gone: number; back: number; moved: boolean }

/** Theo dõi việc đăng nhập của một tab. */
export class LoginTracker {
  private origin = '';
  private form: FormKind | null = null;
  private username: { value: string; origin: string; at: number } | null = null;
  private candidate: Candidate | null = null;
  private timer = 0;

  constructor(private readonly host: Host) {}

  /** `origin` do phần native đưa, không do trang tự khai. */
  receive(origin: string, message: FromPage): void {
    const { host } = this;
    this.origin = origin;
    switch (message.t) {
      case 'hello':
        this.form = null;
        if (this.candidate) Object.assign(this.candidate, { moved: true, gone: 0, back: 0 });
        return;
      case 'gone':
        this.form = null;
        return;
      case 'form':
        this.form = message.form.kind;
        return host.reply({ t: 'form', fill: host.on() ? this.automatic(message.form) : null });
      case 'field': return this.onField(message.kind, message.empty);
      case 'username':
        this.username = { value: message.value.slice(0, MAX_USERNAME).trim(), origin, at: Date.now() };
        return;
      case 'submit': return this.onSubmit(message.submit);
      default: return;
    }
  }

  fill(login: Login): void {
    const { host, origin, form } = this;
    if (!match(login.origin, origin)) return;
    host.reply({ t: 'fill', fill: { username: login.username, password: form === 'username' ? null : login.password } });
    if (!host.isPrivate) host.change(touch(host.vault(), login.id));
    host.show(null);
  }
  generate(): void {
    this.host.reply({ t: 'generated', password: generatePassword() });
    this.host.show(null);
  }
  dispose(): void {
    clearInterval(this.timer);
    this.timer = 0;
    this.candidate = null;
  }

  /** Chỉ tự điền đúng địa chỉ đã lưu, trên trang có mã hóa, ngoài tab riêng tư. */
  private automatic({ kind, username, empty }: PageForm): PageFill | null {
    if (kind !== 'login' || !empty || this.host.isPrivate || !isSecure(this.origin)) return null;
    const exact = this.host.vault().logins.filter((l) => l.origin === this.origin);
    const login = username ? exact.find((l) => l.username === username) : exact[0];
    return login ? { username: login.username, password: login.password } : null;
  }

  private choices(): Login[] {
    const { logins } = this.host.vault();
    return (['exact', 'related'] as const).flatMap((how) => logins.filter((l) => match(l.origin, this.origin) === how));
  }

  private onField(kind: FormKind, empty: boolean): void {
    const { host, origin } = this;
    this.form = kind;
    if (!host.on() || this.candidate) return;
    if (kind === 'new') return host.show(empty && !host.isPrivate && !host.vault().never.includes(origin) ? { kind: 'generate', origin } : null);
    const logins = this.choices();
    // Chỉ có một tài khoản và đã điền rồi thì không có gì để chọn.
    host.show(logins.length > (empty ? 0 : 1) ? { kind: 'choose', origin, logins } : null);
  }

  private onSubmit({ kind, username, password }: PageSubmit): void {
    const { host, origin } = this;
    if (!password || password.length > MAX_PASSWORD || host.isPrivate || !host.on()) return;
    const earlier = this.username && match(this.username.origin, origin) && Date.now() - this.username.at < USERNAME_MS ? this.username.value : '';
    this.candidate = { origin, kind, username: username.slice(0, MAX_USERNAME).trim() || earlier, password, ticks: 0, gone: 0, back: 0, moved: false };
    this.timer ||= window.setInterval(() => this.tick(), TICK_MS);
  }

  /** Chỉ hỏi lưu khi ô mật khẩu đã biến mất, tức là đăng nhập có vẻ đã thành. */
  private tick(): void {
    const { candidate } = this;
    if (!candidate) return this.dispose();
    candidate.ticks++;
    if (this.host.loading()) return;
    if (this.form !== null && this.form !== 'username') { candidate.back++; candidate.gone = 0; }
    else { candidate.gone++; candidate.back = 0; }
    const done = candidate.gone >= STABLE_TICKS || (candidate.kind === 'new' && candidate.ticks >= NEW_TICKS);
    if (!done && !(candidate.moved && candidate.back >= STABLE_TICKS) && candidate.ticks < WAIT_TICKS) return;
    this.dispose();
    if (done) this.offer(candidate);
  }

  private offer({ origin, username, password }: Candidate): void {
    const { host } = this;
    const vault = host.vault();
    if (vault.never.includes(origin)) return;
    // Cùng tên miền chính tính là một nơi, để đăng nhập ở trang con không tạo thêm bản trùng.
    const known = vault.logins.filter((l) => match(l.origin, origin));
    const same = known.find((l) => (l.username === username || !username) && l.password === password);
    if (same) return host.change(touch(vault, same.id));
    const existing = known.find((l) => l.username === username && l.origin === origin) ?? (username ? known.find((l) => l.username === username) : undefined);
    host.show({ kind: 'save', origin: existing?.origin ?? origin, username, password, update: existing !== undefined });
  }
}
