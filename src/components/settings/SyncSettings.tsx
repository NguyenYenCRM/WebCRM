import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Provider, SignInMethods, SignInResult, SyncState } from '../../../shared/sync/api';
import { useLibrary } from '../../hooks/useLibrary';
import { useBrowserStore } from '../../stores/browser-store';
import { errorText } from '../../utils/errors';
import { BUTTON, Card, Row } from './Controls';
import { ImportBookmarks } from './SystemSettings';

const PRIMARY = 'shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60';
const FIELD = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900';
const NOTE = 'text-sm text-slate-600 dark:text-slate-300';
const load = (): Promise<SyncState> => window.webcrm.sync.state();

export function SyncSettings() {
  const state = useLibrary('sync', load);
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  if (!state) return null;
  if (isPrivate) {
    return <Card><p className={`py-3 ${NOTE}`}>Cửa sổ riêng tư không đăng nhập đồng bộ. Hãy mở mục này ở cửa sổ thường.</p></Card>;
  }
  return (
    <>
      {state.email ? <Account state={state} /> : state.server && <SignIn key={state.server.url} expired={state.status === 'expired' ? state.error : null} />}
      {!state.server?.builtin && !state.email && <Server url={state.server?.url ?? null} />}
      <ImportBookmarks note={state.email
        ? 'Nhập một lần ở đây, rồi máy nào đăng nhập tài khoản này cũng thấy. WebCRM không tự lấy được dấu trang từ tài khoản Google hay Microsoft.'
        : 'WebCRM không tự lấy được dấu trang từ tài khoản Google hay Microsoft, dù dùng cùng email. Hãy nhập một lần ở đây.'} />
      <Card title="Những gì được đồng bộ">
        <p className={`py-3 ${NOTE}`}>
          Dấu trang và thư mục, gồm cả thanh dấu trang. Lịch sử, mật khẩu, cookie, tab đang mở và mọi thứ trong cửa sổ riêng tư không được gửi đi.
          Dấu trang nằm trên máy chủ ở dạng đọc được với người quản lý máy chủ.
        </p>
      </Card>
    </>
  );
}

function Account({ state }: { state: SyncState }) {
  const [leaving, setLeaving] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const { status, lastSyncedAt, error, photo } = state;
  const changePhoto = (work: Promise<void>): void => {
    setPhotoError('');
    void work.catch((reason: unknown) => setPhotoError(errorText(reason)));
  };
  const time = lastSyncedAt === null ? '' : new Date(lastSyncedAt).toLocaleTimeString('vi', { hour: '2-digit', minute: '2-digit' });
  const label = status === 'syncing' ? 'Đang đồng bộ…' : status === 'synced' ? `Đã đồng bộ lúc ${time}` : 'Chưa đồng bộ xong';
  return (
    <Card title="Tài khoản">
      <Row label={state.email!} note="Hồ sơ này chỉ dành cho tài khoản này. Đăng xuất không xóa dấu trang trên máy; người khác đăng nhập sẽ có hồ sơ riêng.">
        <button type="button" className={BUTTON} disabled={leaving} onClick={() => { setLeaving(true); void window.webcrm.sync.signOut().finally(() => setLeaving(false)); }}>Đăng xuất</button>
      </Row>
      <Row label="Ảnh tài khoản" note={photoError || (photo
        ? photo.chosen ? 'Ảnh bạn đã chọn, chỉ hiện trên máy này.' : 'Lấy từ trình duyệt hoặc tài khoản Google đang dùng cùng email.'
        : 'Không thấy ảnh của email này trên máy. Hãy chọn một ảnh PNG hoặc JPG.')}>
        <span className="flex shrink-0 items-center gap-2">
          {photo && <img src={photo.image} alt="Ảnh tài khoản" className="size-9 rounded-full object-cover" />}
          {photo?.chosen && <button type="button" className={BUTTON} onClick={() => changePhoto(window.webcrm.sync.resetPhoto())}>Bỏ ảnh</button>}
          <button type="button" className={BUTTON} onClick={() => changePhoto(window.webcrm.sync.choosePhoto())}>Chọn ảnh…</button>
        </span>
      </Row>
      <div role="status">
        <Row label={label} note="Tự đồng bộ khi bạn sửa dấu trang, khi quay lại cửa sổ và mỗi 5 phút.">
          <button type="button" className={BUTTON} disabled={status === 'syncing'} onClick={() => void window.webcrm.sync.now()}>Đồng bộ ngay</button>
        </Row>
        {state.filledFrom.length > 0 && <p className="pb-3 text-sm">Đã tự lấy dấu trang từ {state.filledFrom.join(', ')}.</p>}
        {error && <p role="alert" className="pb-3 text-sm text-red-700 dark:text-red-400">{error}</p>}
      </div>
    </Card>
  );
}

function SignIn({ expired }: { expired: string | null }) {
  const [methods, setMethods] = useState<SignInMethods | null>(null);
  /** Đang chờ người dùng đăng nhập trong trình duyệt của máy. */
  const [outside, setOutside] = useState(false);
  /** Email vừa được gửi mã; null là đang ở bước nhập email và mật khẩu. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(expired);
  const [notice, setNotice] = useState('');
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => void window.webcrm.sync.methods().then(setMethods), []);

  const run = (email: string, action: () => Promise<SignInResult | 'confirm'>): void => {
    setBusy(true);
    setError(null);
    setNotice('');
    void action()
      .then((result) => {
        if (result === 'confirm') return setSentTo(email);
        if (result !== 'elsewhere') return;
        setSentTo(null);
        form.current?.reset();
        setNotice(`Đã mở ${email || 'tài khoản'} trong cửa sổ riêng. Dấu trang ở cửa sổ này không đổi.`);
      })
      .catch((reason: unknown) => setError(errorText(reason)))
      .finally(() => {
        setBusy(false);
        setOutside(false);
      });
  };
  const signInWith = (provider: Provider): void => {
    setOutside(true);
    run('', () => window.webcrm.sync.signInWith(provider));
  };
  const sendCode = (email: string): void => run(email, () => window.webcrm.sync.sendCode(email).then(() => 'confirm'));
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const { signIn, signInWithCode } = window.webcrm.sync;
    if (sentTo !== null) return run(sentTo, () => signInWithCode(sentTo, String(data.get('code'))));
    const email = String(data.get('email')).trim();
    const password = String(data.get('password'));
    run(email, () => signIn(email, password));
  };
  const messages = (
    <>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
    </>
  );
  if (sentTo !== null) {
    return (
      <Card title="Nhập mã trong email" note={`WebCRM đã gửi mã tới ${sentTo}. Nếu không thấy, hãy xem cả mục thư rác.`}>
        <form key="code" ref={form} onSubmit={submit} className="space-y-3 py-3">
          <Field name="code" label="Mã trong email" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={40} autoFocus />
          {messages}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={PRIMARY} disabled={busy}>{busy ? 'Đang kết nối…' : 'Xác nhận'}</button>
            <button type="button" className={BUTTON} disabled={busy} onClick={() => sendCode(sentTo)}>Gửi mã khác</button>
            <button type="button" className={BUTTON} disabled={busy} onClick={() => { setSentTo(null); setError(null); }}>Quay lại</button>
          </div>
        </form>
      </Card>
    );
  }
  if (outside) {
    return (
      <Card title="Đăng nhập trong trình duyệt vừa mở" note="Chọn tài khoản của bạn ở đó, rồi quay lại đây. WebCRM không thấy mật khẩu của bạn.">
        <div className="py-3"><button type="button" className={BUTTON} onClick={() => void window.webcrm.sync.cancelSignIn()}>Hủy</button></div>
      </Card>
    );
  }
  const providers = ([['google', 'Google'], ['microsoft', 'Microsoft']] as const).filter(([id]) => methods?.[id]);
  return (
    <Card title="Đăng nhập" note="Dấu trang của chính email đó trong Edge, Chrome, Cốc Cốc trên máy này được tự lấy vào. Máy khác đăng nhập cũng thấy.">
      {providers.length > 0 && (
        <div className="flex flex-wrap gap-2 py-3">
          {providers.map(([id, name]) => <button key={id} type="button" className={PRIMARY} disabled={busy} onClick={() => signInWith(id)}>Đăng nhập bằng {name}</button>)}
        </div>
      )}
      {methods?.password === false ? <div className="py-3">{messages}</div> : <form key="password" ref={form} onSubmit={submit} className="space-y-3 py-3">
        <Field name="email" label="Email" type="email" autoComplete="username" maxLength={320} />
        <Field name="password" label="Mật khẩu WebCRM" type="password" autoComplete="current-password" maxLength={72}
          note={`Lần đầu: tự đặt, ít nhất 8 ký tự, không dùng lại mật khẩu Gmail.${methods?.code ? '' : ' Hãy ghi lại, vì WebCRM chưa có nút lấy lại mật khẩu.'}`} />
        {messages}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={PRIMARY} disabled={busy}>{busy ? 'Đang kết nối…' : 'Đăng nhập'}</button>
          {methods?.code && (
            <button type="button" className={BUTTON} disabled={busy} onClick={() => {
              const input = form.current!.elements.namedItem('email') as HTMLInputElement;
              if (input.reportValidity()) sendCode(input.value.trim());
            }}>Gửi mã qua email, không cần mật khẩu</button>
          )}
        </div>
      </form>}
    </Card>
  );
}

/** Chỉ hiện khi bản cài chưa gắn sẵn máy chủ. */
function Server({ url }: { url: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const save = (address: string, key: string): void => {
    setError(null);
    void window.webcrm.sync.setServer(address, key).catch((reason: unknown) => setError(errorText(reason)));
  };
  if (url) {
    return (
      <Card title="Máy chủ đồng bộ">
        <Row label={url}><button type="button" className={BUTTON} onClick={() => save('', '')}>Đổi máy chủ</button></Row>
      </Card>
    );
  }
  return (
    <Card title="Máy chủ đồng bộ" note="Đồng bộ cần một dự án Supabase do bạn giữ. Lấy hai giá trị này ở trang quản lý của dự án.">
      <form className="space-y-3 py-3" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        save(String(data.get('url')), String(data.get('key')));
      }}>
        <Field name="url" label="Địa chỉ dự án" type="text" placeholder="https://ten-du-an.supabase.co" maxLength={2000} />
        <Field name="key" label="Khóa công khai" type="text" placeholder="sb_publishable_…" maxLength={4000} />
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <button type="submit" className={PRIMARY}>Lưu máy chủ</button>
      </form>
    </Card>
  );
}

function Field({ label, note, type, ...input }: { label: string; note?: string; name: string; type: string; autoComplete?: string; autoFocus?: boolean; inputMode?: 'numeric'; placeholder?: string; minLength?: number; maxLength: number }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const [accented, setAccented] = useState(false);
  const secret = type === 'password';
  const Icon = visible ? EyeOff : Eye;
  return (
    <div>
      <label htmlFor={id} className="text-sm">{label}</label>
      <div className="relative mt-1">
        <input id={id} required spellCheck={false} type={secret && visible ? 'text' : type} className={`${FIELD} ${secret ? 'pr-11' : ''}`} {...input}
          {...(secret ? { onInput: (e: FormEvent<HTMLInputElement>) => setAccented(/[^\x20-\x7e]|^ | $/.test(e.currentTarget.value)) } : {})} />
        {secret && (
          <button type="button" aria-label="Hiện mật khẩu" title={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} aria-pressed={visible} onClick={() => setVisible(!visible)}
            className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100">
            <Icon className="size-4.5" aria-hidden />
          </button>
        )}
      </div>
      {accented && <p role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-400">Mật khẩu đang có chữ có dấu, hoặc có dấu cách ở đầu hay cuối. Nếu không cố ý, hãy tắt bộ gõ tiếng Việt rồi gõ lại.</p>}
      {note && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{note}</p>}
    </div>
  );
}
