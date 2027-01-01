import { Copy, KeyRound, Trash2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { readPasswords, writePasswords } from '../../../electron/main/passwords/csv';
import { generatePassword, isWeak } from '../../../electron/main/passwords/rules';
import { PasswordField } from './AccountPanel';
import { IconButton } from './Bars';
import { hostOf } from './model';
import { native, send } from './native';
import { Screen } from './Panels';
import { importLogins, MAX_PASSWORD, putLogin, webOrigin, type Login } from './passwords';
import { SiteIcon } from './SiteIcon';
import { changeVault, notify, resetVault, useStore } from './store';

const unlock = (reason: string): Promise<boolean> => native('authenticate', { reason }).catch(() => false);

export function PasswordsPanel() {
  const { vault, vaultLocked } = useStore();
  const [query, setQuery] = useState('');
  /** Mật khẩu chỉ hiện sau khi mở khóa máy, tới khi rời màn hình này. */
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Login | 'new' | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const needUnlock = async (reason: string): Promise<boolean> => {
    if (open) return true;
    const ok = await unlock(reason);
    setOpen(ok);
    return ok;
  };
  if (vaultLocked) {
    return (
      <Screen title="Mật khẩu" back="settings">
        <p className="empty">Không mở được mật khẩu đã lưu, thường vì khóa bảo mật của máy đã đổi.</p>
        <div className="buttons"><button type="button" onClick={resetVault}>Xóa và bắt đầu lại</button></div>
      </Screen>
    );
  }
  if (editing) return <Edit login={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />;
  const words = query.trim().toLowerCase();
  const shown = vault.logins.filter((l) => `${l.origin} ${l.username}`.toLowerCase().includes(words)).sort((a, b) => hostOf(a.origin).localeCompare(hostOf(b.origin)));
  const weak = open ? vault.logins.filter((l) => isWeak(l.password)).length : 0;
  const read = async (chosen: File | undefined): Promise<void> => {
    const entries = chosen && readPasswords(await chosen.text().catch(() => ''));
    if (!entries) return notify('File này không phải danh sách mật khẩu (.csv).');
    const result = importLogins(vault, entries);
    changeVault(result.vault);
    notify(`Đã nhập ${result.added} mật khẩu. Hãy xóa file .csv đó, vì ai mở cũng đọc được.`);
  };
  const exportAll = async (): Promise<void> => {
    if (!await needUnlock('Xuất mật khẩu đã lưu')) return;
    send('exportFile', { name: 'mat-khau-webcrm.csv', text: writePasswords(vault.logins.map((l) => ({ url: `${l.origin}/`, username: l.username, password: l.password }))) });
  };
  return (
    <Screen title="Mật khẩu" back="settings">
      <label className="search-box"><KeyRound size={17} aria-hidden /><input type="search" aria-label="Tìm mật khẩu" placeholder="Tìm mật khẩu" value={query} autoCapitalize="none" autoCorrect="off" onChange={(e) => setQuery(e.target.value)} /></label>
      {shown.length === 0 && <p className="empty muted">{words ? 'Không tìm thấy.' : 'Chưa lưu mật khẩu nào. Khi bạn đăng nhập một trang, WebCRM sẽ hỏi có lưu không.'}</p>}
      {shown.map((l) => (
        <div key={l.id} className="list-row">
          <button type="button" className="row" onClick={() => void needUnlock('Xem mật khẩu đã lưu').then((ok) => { if (ok) setEditing(l); })}>
            <SiteIcon url={l.origin} /><span className="row-text"><b>{hostOf(l.origin)}</b><small>{l.username || '(không có tên)'}</small></span>
          </button>
          <IconButton label={`Chép mật khẩu ${hostOf(l.origin)}`} onClick={() => void needUnlock('Chép mật khẩu đã lưu').then((ok) => { if (ok) { send('copy', { text: l.password, secret: true }); notify('Đã chép mật khẩu.'); } })}><Copy /></IconButton>
        </div>
      ))}
      {weak > 0 && <p className="note danger">{weak} mật khẩu yếu, nên đổi trên các trang đó.</p>}
      <div className="buttons">
        <button type="button" onClick={() => setEditing('new')}>Thêm</button>
        <button type="button" onClick={() => file.current?.click()}>Nhập từ file .csv</button>
        <button type="button" disabled={vault.logins.length === 0} onClick={() => void exportAll()}>Xuất ra file .csv</button>
      </div>
      <input ref={file} type="file" accept=".csv,text/csv,text/comma-separated-values" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
      {vault.never.length > 0 && (
        <details className="card setting column">
          <summary>Không lưu mật khẩu ở ({vault.never.length})</summary>
          {vault.never.map((o) => <p key={o} className="setting"><span>{hostOf(o)}</span><IconButton label={`Bỏ ${hostOf(o)}`} onClick={() => changeVault({ ...vault, never: vault.never.filter((x) => x !== o) })}><Trash2 /></IconButton></p>)}
        </details>
      )}
      <p className="muted note">Mật khẩu được mã hóa và chỉ nằm trên máy này, không được đồng bộ.</p>
    </Screen>
  );
}

function Edit({ login, onDone }: { login: Login | null; onDone(): void }) {
  const { vault } = useStore();
  const [address, setAddress] = useState(login ? hostOf(login.origin) : '');
  const [username, setUsername] = useState(login?.username ?? '');
  const [password, setPassword] = useState(login?.password ?? '');
  const [error, setError] = useState('');
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const typed = address.trim();
    const origin = login && address === hostOf(login.origin) ? login.origin : webOrigin(/^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`);
    if (!origin) return setError('Hãy nhập địa chỉ trang, ví dụ facebook.com');
    const same = vault.logins.find((l) => l.origin === origin && l.username === username.trim());
    if (same && same.id !== login?.id) return setError('Tài khoản này đã có trong danh sách.');
    changeVault(putLogin(vault, { id: login?.id, origin, username: username.trim(), password, used: login?.used ?? 0 }));
    onDone();
  };
  return (
    <section className="screen" role="dialog" aria-label="Sửa mật khẩu">
      <form className="form screen-body" onSubmit={submit}>
        <h2>{login ? 'Mật khẩu đã lưu' : 'Thêm mật khẩu'}</h2>
        <label>Trang web<input required value={address} inputMode="url" autoCapitalize="none" autoCorrect="off" onChange={(e) => setAddress(e.target.value)} /></label>
        <label>Tên đăng nhập<input value={username} autoCapitalize="none" autoCorrect="off" maxLength={500} onChange={(e) => setUsername(e.target.value)} /></label>
        <PasswordField label="Mật khẩu" value={password} onChange={setPassword} autoComplete="off" maxLength={MAX_PASSWORD} required />
        {!login && <button type="button" onClick={() => setPassword(generatePassword())}>Tạo mật khẩu mạnh</button>}
        {error && <p className="danger" role="alert">{error}</p>}
        <button type="submit" className="primary">Lưu</button>
        {login && <button type="button" className="danger" onClick={() => { changeVault({ ...vault, logins: vault.logins.filter((l) => l.id !== login.id) }); onDone(); }}>Xóa</button>}
        <button type="button" onClick={onDone}>Hủy</button>
      </form>
    </section>
  );
}
