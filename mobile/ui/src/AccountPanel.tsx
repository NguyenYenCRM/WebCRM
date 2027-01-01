import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { IconButton } from './Bars';
import { Screen } from './Panels';
import { account, notify, useStore } from './store';

const TIME = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
export const textOf = (error: unknown): string => (error instanceof Error ? error.message : 'Không thực hiện được. Hãy thử lại.');

export function AccountPanel() {
  const { email } = useStore().account;
  return (
    <Screen title={email ? 'Tài khoản' : 'Đăng nhập'} back={null}>
      {!account.available ? <p className="empty muted">Bản này chưa có máy chủ đồng bộ.</p> : email ? <SignedIn /> : <SignIn />}
      <p className="muted note">Chỉ dấu trang và thư mục được gửi đi. Lịch sử, mật khẩu, cookie và các tab ở lại trên máy này. Dấu trang nằm trên máy chủ ở dạng đọc được với người quản lý máy chủ.</p>
    </Screen>
  );
}

function SignedIn() {
  const { email, status, error, lastSyncedAt } = useStore().account;
  const count = useStore((s) => s.bookmarks.length);
  return (
    <>
      <div className="card settings">
        <p className="setting"><span><b className="break">{email}</b><small>{count} dấu trang trên máy này</small></span></p>
        <button type="button" className="setting" disabled={status === 'syncing'} onClick={() => void account.run()}>
          <span>Đồng bộ ngay<small role="status">{status === 'syncing' ? 'Đang đồng bộ…' : lastSyncedAt ? `Đã đồng bộ lúc ${TIME.format(lastSyncedAt)}` : 'Chưa đồng bộ xong'}</small></span>
        </button>
      </div>
      {error && <p className="danger note" role="alert">{error}</p>}
      <p className="muted note">Tự đồng bộ khi bạn sửa dấu trang, khi quay lại ứng dụng và mỗi 5 phút.</p>
      <div className="buttons"><button type="button" onClick={() => void account.signOut()}>Đăng xuất</button></div>
    </>
  );
}

function SignIn() {
  const expired = useStore((s) => s.account.error);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  /** Email vừa được gửi mã; null là đang ở bước nhập email và mật khẩu. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [mailReady, setMailReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(expired);
  useEffect(() => { void account.mailReady().then(setMailReady); }, []);
  const run = async (work: () => Promise<'signed-in' | 'confirm'>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      if (await work() === 'confirm') setSentTo(email.trim());
      else notify(`Đã đăng nhập ${useStore.getState().account.email ?? ''}`);
    } catch (reason) {
      setError(textOf(reason));
    }
    setBusy(false);
  };
  const sendCode = (): void => void run(() => account.sendCode(email.trim()).then(() => 'confirm'));
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void run(() => (sentTo === null ? account.signIn(email.trim(), password) : account.signInWithCode(sentTo, code.replace(/\s/g, ''))));
  };
  const problem = error && <p className="danger" role="alert">{error}</p>;
  if (sentTo !== null) {
    return (
      <form className="form" onSubmit={submit}>
        <p>WebCRM đã gửi mã tới <b className="break">{sentTo}</b>. Nếu không thấy, hãy xem cả mục thư rác.</p>
        <label>Mã trong email<input required value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={40} onChange={(e) => setCode(e.target.value)} /></label>
        {problem}
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Đang kết nối…' : 'Xác nhận'}</button>
        <button type="button" disabled={busy} onClick={sendCode}>Gửi mã khác</button>
        <button type="button" disabled={busy} onClick={() => { setSentTo(null); setError(null); }}>Quay lại</button>
      </form>
    );
  }
  return (
    <form className="form" onSubmit={submit}>
      <p>Đăng nhập cùng email với WebCRM trên máy tính để có ngay dấu trang của bạn ở đây. Email nào cũng được, không cần tạo tài khoản trước.</p>
      <label>Email<input required type="email" value={email} autoComplete="username" autoCapitalize="none" autoCorrect="off" maxLength={320} onChange={(e) => setEmail(e.target.value)} /></label>
      <PasswordField label="Mật khẩu WebCRM" value={password} onChange={setPassword} autoComplete="current-password" maxLength={72} required />
      <p className="muted">Lần đầu: tự đặt, ít nhất 8 ký tự, không dùng lại mật khẩu Gmail.{mailReady ? '' : ' Hãy ghi lại, vì WebCRM chưa có nút lấy lại mật khẩu.'}</p>
      {problem}
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Đang kết nối…' : 'Đăng nhập'}</button>
      {mailReady && <button type="button" disabled={busy || !/^\S+@\S+$/.test(email.trim())} onClick={sendCode}>Gửi mã qua email, không cần mật khẩu</button>}
    </form>
  );
}

export function PasswordField({ label, value, onChange, ...input }: { label: string; value: string; onChange(value: string): void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="secret">
      <label>{label}<input type={visible ? 'text' : 'password'} value={value} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => onChange(e.target.value)} {...input} /></label>
      <IconButton label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff /> : <Eye />}</IconButton>
    </div>
  );
}
