import { randomUUID } from 'node:crypto';
import { clipboard, ipcMain, screen, systemPreferences, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents, type WebFrameMain } from 'electron';
import { FORM_KINDS, PAGE, type FormKind, type PageFill } from '../../../shared/page-passwords';
import { NO_PASSWORDS, type AccountChoice, type PasswordAnswer, type PasswordPrompt, type PasswordState } from '../../../shared/passwords';
import type { PasswordRecord } from '../../database';
import type { ProfileContext } from '../data-port';
import { asBoolean, asOneOf, asRecord, asString } from '../ipc/validate';
import { webOrigin } from '../permission-manager';
import { generatePassword, isSecure, match, siteOf } from './rules';
import { canStore, MAX_PASSWORD, saveLogin, unseal } from './vault';

const TICK_MS = 700;
/** Quá khoảng này mà trang vẫn còn ô mật khẩu thì coi như đăng nhập không thành. */
const WAIT_TICKS = 85;
/** Trang đổi mật khẩu thường giữ nguyên form sau khi xong. */
const NEW_TICKS = 5;
const STABLE_TICKS = 2;
const USERNAME_MS = 5 * 60_000;
const PROMPT_MS = 15_000;
const CLIPBOARD_MS = 60_000;
const UNLOCK_MS = 5 * 60_000;
const MAX_USERNAME = 500;

interface Form { frame: WebFrameMain; origin: string; kind: FormKind }
interface Candidate { origin: string; username: string; password: string; kind: FormKind; ticks: number; gone: number; back: number; moved: boolean }

interface Page {
  contents: WebContents;
  profile: ProfileContext;
  /** Góc trên trái của trang trên màn hình. */
  corner: () => { x: number; y: number };
  forms: Map<string, Form>;
  /** Khung có ô vừa được bấm; mật khẩu chỉ được gửi vào đúng khung này. */
  focused: Form | null;
  username: { value: string; site: string; at: number } | null;
  candidate: Candidate | null;
  timer: NodeJS.Timeout | null;
  prompt: { view: PasswordPrompt; origin: string; password: string; at: number } | null;
  picker: PasswordState['picker'];
}

const keyOf = (frame: WebFrameMain): string => `${frame.processId}:${frame.routingId}`;

/** Khung đã bị gỡ hoặc đã sang trang khác thì không còn là nơi được nhận mật khẩu. */
function alive({ frame, origin }: Form): boolean {
  try {
    // Electron 32 không có isDestroyed; ở đó đọc origin của khung đã bị gỡ sẽ báo lỗi.
    return !(frame as Partial<WebFrameMain>).isDestroyed?.() && frame.origin === origin;
  } catch {
    return false;
  }
}

/** Nhận ra lúc đăng nhập để hỏi lưu, và điền tài khoản đã lưu. Mật khẩu không bao giờ đi qua giao diện ở hai việc này. */
export class PasswordManager {
  private pages = new Map<WebContents, Page>();
  private unlockedAt = 0;

  constructor(private events: { onChanged(contents: WebContents): void; onSaved(): void }) {
    ipcMain.handle(PAGE.form, (event, value: unknown) => {
      const from = this.from(event);
      if (!from) return null;
      const r = asRecord(value);
      return this.onForm(from.page, { ...from.form, kind: asOneOf(r['kind'], FORM_KINDS) }, asString(r['username'], 10_000), asBoolean(r['empty']));
    });
    const on = (channel: string, run: (page: Page, form: Omit<Form, 'kind'>, value: unknown) => void): void => {
      ipcMain.on(channel, (event, value: unknown) => {
        const from = this.from(event);
        if (!from) return;
        try {
          run(from.page, from.form, value);
        } catch {
          // Dữ liệu lạ từ trang: bỏ qua.
        }
      });
    };
    on(PAGE.gone, (page, { frame }) => {
      if (page.forms.delete(keyOf(frame))) this.changed(page);
    });
    on(PAGE.username, (page, { origin }, value) => {
      page.username = { value: asString(value, MAX_USERNAME).trim(), site: siteOf(origin), at: Date.now() };
    });
    on(PAGE.typing, (page) => this.closePicker(page.contents));
    on(PAGE.field, (page, form, value) => this.onField(page, form, asRecord(value)));
    on(PAGE.submit, (page, { origin }, value) => {
      const r = asRecord(value);
      this.onSubmit(page, origin, asOneOf(r['kind'], FORM_KINDS), asString(r['username'], MAX_USERNAME).trim(), asString(r['password'], MAX_PASSWORD));
    });
  }

  watch(contents: WebContents, profile: ProfileContext, corner: Page['corner']): void {
    const page: Page = { contents, profile, corner, forms: new Map(), focused: null, username: null, candidate: null, timer: null, prompt: null, picker: null };
    this.pages.set(contents, page);
    contents.on('did-navigate', () => {
      page.forms.clear();
      page.focused = null;
      page.picker = null;
      if (page.candidate) Object.assign(page.candidate, { moved: true, gone: 0, back: 0 });
      if (page.prompt && Date.now() - page.prompt.at > PROMPT_MS) page.prompt = null;
      this.changed(page);
    });
    contents.once('destroyed', () => {
      this.forget(page);
      this.pages.delete(contents);
    });
  }

  // ---- Giao diện hỏi --------------------------------------------------------

  state(contents: WebContents): PasswordState {
    const page = this.pages.get(contents);
    if (!page) return NO_PASSWORDS;
    return { prompt: page.prompt?.view ?? null, accounts: this.choices(page).map(toChoice), picker: page.picker };
  }

  answer(contents: WebContents, id: string, answer: PasswordAnswer, username: string): void {
    const page = this.pages.get(contents);
    const prompt = page?.prompt;
    if (!page || prompt?.view.id !== id) return;
    const { store } = page.profile;
    if (answer === 'save') saveLogin(store, prompt.origin, username, prompt.password);
    if (answer === 'never') store.passwords.setNever(prompt.origin, true);
    page.prompt = null;
    this.changed(page);
    if (answer !== 'dismiss') this.events.onSaved();
  }

  /** Điền tài khoản người dùng vừa chọn. Chỉ nhận tài khoản thuộc về trang đang mở. */
  fill(contents: WebContents, id: number): void {
    const page = this.pages.get(contents);
    const form = page && this.targetOf(page);
    const record = page && this.choices(page).find((r) => r.id === id);
    if (!page || !form || !record) return;
    const password = unseal(record);
    if (password === null) throw new Error('Không mở khóa được mật khẩu này. Khóa của hệ điều hành có thể đã đổi.');
    form.frame.send(PAGE.fill, { username: record.username, password: form.kind === 'username' ? null : password } satisfies PageFill);
    if (!page.profile.isPrivate) page.profile.store.passwords.touch(id);
    this.closePicker(contents);
  }

  fillGenerated(contents: WebContents): void {
    const page = this.pages.get(contents);
    const form = page?.focused;
    if (!page || page.picker?.kind !== 'generate' || !form || !alive(form)) return;
    form.frame.send(PAGE.generated, generatePassword());
    this.closePicker(contents);
  }

  closePicker(contents?: WebContents): void {
    for (const page of this.pages.values()) {
      if (!page.picker || (contents && page.contents !== contents)) continue;
      page.picker = null;
      this.changed(page);
    }
  }

  // ---- Xem và chép -----------------------------------------------------------

  /** Máy Mac có Touch ID thì hỏi vân tay trước khi cho xem; các máy khác Electron không có bước này. */
  async unlock(reason: string): Promise<boolean> {
    if (process.platform !== 'darwin' || !systemPreferences.canPromptTouchID() || Date.now() - this.unlockedAt < UNLOCK_MS) return true;
    try {
      await systemPreferences.promptTouchID(reason);
      this.unlockedAt = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  copy(password: string): void {
    void clipboard.writeText(password);
    setTimeout(() => {
      // Electron 45 trả về Promise, Electron 32 trả về chuỗi.
      void Promise.resolve(clipboard.readText()).then((text) => {
        if (text === password) void clipboard.clear();
      }).catch(() => undefined);
    }, CLIPBOARD_MS).unref();
  }

  // ---- Tin từ trang -----------------------------------------------------------

  private from(event: IpcMainEvent | IpcMainInvokeEvent): { page: Page; form: Omit<Form, 'kind'> } | null {
    const page = this.pages.get(event.sender);
    const frame = event.senderFrame;
    // Khung bị cô lập (sandbox, srcdoc lạ) có origin "null" và không được dùng tới mật khẩu.
    const origin = frame && webOrigin(frame.origin);
    return page && frame && origin ? { page, form: { frame, origin } } : null;
  }

  private onForm(page: Page, form: Form, username: string, empty: boolean): PageFill | null {
    page.forms.set(keyOf(form.frame), form);
    this.changed(page);
    const { profile, contents } = page;
    // Khung nhúng, trang không mã hóa và cửa sổ riêng tư: chỉ điền khi người dùng tự chọn.
    if (form.kind !== 'login' || !empty || profile.isPrivate || !profile.prefs.get('passwords.autofill')) return null;
    if (form.frame !== contents.mainFrame || !isSecure(form.origin)) return null;
    const exact = profile.store.passwords.list().filter((r) => r.origin === form.origin);
    const record = username ? exact.find((r) => r.username === username) : exact[0];
    const password = record && unseal(record);
    return record && password ? { username: record.username, password } : null;
  }

  private onField(page: Page, { frame, origin }: Omit<Form, 'kind'>, r: Record<string, unknown>): void {
    const kind = asOneOf(r['kind'], FORM_KINDS);
    const empty = asBoolean(r['empty']);
    const number = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(Math.max(v, 0), 20_000)) : 0);
    page.focused = { frame, origin, kind };
    page.forms.set(keyOf(frame), page.focused);
    const { profile } = page;
    const offer = kind === 'new'
      ? empty && !profile.isPrivate && profile.prefs.get('passwords.save') && canStore() && !profile.store.passwords.neverList().includes(origin)
      : profile.prefs.get('passwords.autofill') && this.choices(page).length > (empty ? 0 : 1);
    if (!offer) return this.closePicker(page.contents);
    let place = { x: number(r['x']), y: number(r['y']), width: number(r['width']) };
    if (frame !== page.contents.mainFrame) {
      // Khung nhúng không biết mình nằm ở đâu trong trang, nên danh sách hiện ngay dưới con trỏ.
      const [cursor, corner] = [screen.getCursorScreenPoint(), page.corner()];
      place = { x: Math.max(0, cursor.x - corner.x - 20), y: Math.max(0, cursor.y - corner.y + 14), width: place.width };
    }
    page.picker = { ...place, kind: kind === 'new' ? 'generate' : 'accounts' };
    this.changed(page);
  }

  private onSubmit(page: Page, origin: string, kind: FormKind, typed: string, password: string): void {
    const { profile } = page;
    if (!password || profile.isPrivate || !profile.prefs.get('passwords.save') || !canStore()) return;
    const site = siteOf(origin);
    const earlier = page.username && page.username.site === site && Date.now() - page.username.at < USERNAME_MS ? page.username.value : '';
    page.candidate = { origin, username: typed || earlier, password, kind, ticks: 0, gone: 0, back: 0, moved: false };
    page.timer ??= setInterval(() => this.tick(page), TICK_MS);
  }

  /** Chỉ hỏi lưu khi ô mật khẩu đã biến mất, tức là đăng nhập có vẻ đã thành. */
  private tick(page: Page): void {
    const { candidate, contents } = page;
    if (!candidate || contents.isDestroyed()) return this.forget(page);
    candidate.ticks++;
    if (contents.isLoadingMainFrame()) return;
    for (const [key, form] of page.forms) if (!alive(form)) page.forms.delete(key);
    const asking = [...page.forms.values()].some((f) => f.kind !== 'username');
    if (asking) { candidate.back++; candidate.gone = 0; }
    else { candidate.gone++; candidate.back = 0; }
    const done = candidate.gone >= STABLE_TICKS || (candidate.kind === 'new' && candidate.ticks >= NEW_TICKS);
    if (!done && !(candidate.moved && candidate.back >= STABLE_TICKS) && candidate.ticks < WAIT_TICKS) return;
    this.forget(page);
    if (done) this.offer(page, candidate);
  }

  private offer(page: Page, { origin, username, password }: Candidate): void {
    const { store } = page.profile;
    if (store.passwords.neverList().includes(origin)) return;
    // Cùng tên miền chính tính là một nơi, để đăng nhập ở trang con không tạo thêm bản trùng.
    const known = store.passwords.list().filter((r) => match(r.origin, origin));
    const same = known.find((r) => (r.username === username || !username) && unseal(r) === password);
    if (same) return store.passwords.touch(same.id);
    const existing = known.find((r) => r.username === username && r.origin === origin) ?? (username ? known.find((r) => r.username === username) : undefined);
    const target = existing?.origin ?? origin;
    page.prompt = { view: { id: randomUUID(), host: new URL(target).host, username, update: existing !== undefined }, origin: target, password, at: Date.now() };
    this.changed(page);
  }

  // ---- Việc chung --------------------------------------------------------------

  private targetOf(page: Page): Form | null {
    if (page.focused && page.focused.kind !== 'new' && alive(page.focused)) return page.focused;
    const forms = [...page.forms.values()].filter((f) => f.kind !== 'new' && alive(f));
    return forms.find((f) => f.kind === 'login') ?? forms[0] ?? null;
  }

  private choices(page: Page): PasswordRecord[] {
    const form = this.targetOf(page);
    if (!form) return [];
    const known = page.profile.store.passwords.list();
    return (['exact', 'related'] as const).flatMap((how) => known.filter((r) => match(r.origin, form.origin) === how));
  }

  private forget(page: Page): void {
    if (page.timer) clearInterval(page.timer);
    page.timer = null;
    page.candidate = null;
  }

  private changed({ contents }: Page): void {
    if (!contents.isDestroyed()) this.events.onChanged(contents);
  }
}

const toChoice = ({ id, username, origin }: PasswordRecord): AccountChoice => ({ id, username, host: new URL(origin).host });
