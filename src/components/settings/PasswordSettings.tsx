import { ChevronRight, Copy, Eye, EyeOff, Globe, KeyRound, Pencil, Plus, Trash2, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { PasswordReport, SavedPassword } from '../../../shared/passwords';
import { useLibrary } from '../../hooks/useLibrary';
import { errorText } from '../../utils/errors';
import { Dialog } from '../browser/Dialog';
import { IconButton } from '../browser/IconButton';
import { EmptyState, FIELD, PRIMARY, SearchField } from '../sidebar/PanelParts';
import { BUTTON, Card, Row, Toggle } from './Controls';

const load = () => window.webcrm.passwords.list();
/** Mật khẩu đang hiện tự ẩn sau khoảng này, phòng khi người dùng rời máy. */
const SHOW_MS = 30_000;
const plain = (text: string): string => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');

type Editing = SavedPassword | 'new' | null;

function bySite(items: SavedPassword[]): [string, SavedPassword[]][] {
  const groups = new Map<string, SavedPassword[]>();
  for (const item of items) groups.set(item.site, [...(groups.get(item.site) ?? []), item]);
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}

export function PasswordSettings() {
  const list = useLibrary('passwords', load);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<Editing>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [report, setReport] = useState<PasswordReport | null>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  // Danh sách dài thì dòng báo có thể nằm ngoài màn hình.
  useEffect(() => void notice.current?.scrollIntoView({ block: 'nearest' }), [message]);
  const checked = report !== null;
  // Vừa sửa hoặc xóa thì kết quả kiểm tra cũ không còn đúng.
  useEffect(() => { if (checked) void window.webcrm.passwords.check().then(setReport); }, [list, checked]);
  if (!list) return null;

  const fail = (reason: unknown): void => setMessage({ text: errorText(reason), bad: true });
  const run = (work: Promise<string | null>): void => {
    setMessage(null);
    work.then((result) => { if (result) setMessage({ text: result, bad: false }); }, fail);
  };
  const wanted = plain(text.trim());
  const groups = bySite(list.items.filter((i) => plain(`${i.host} ${i.username}`).includes(wanted)));
  const { passwords } = window.webcrm;

  return (
    <>
      <Card>
        <Toggle name="passwords.save" label="Hỏi lưu mật khẩu" note="Sau khi bạn đăng nhập vào một trang, WebCRM hỏi có lưu không. Cửa sổ riêng tư không bao giờ hỏi." />
        <Toggle name="passwords.autofill" label="Tự điền khi đăng nhập" note="Chỉ điền ở đúng trang đã lưu. Trang không mã hóa (http) thì bạn phải tự chọn tài khoản." />
      </Card>
      {!list.available && (
        <p role="alert" className="mb-5 rounded-xl bg-amber-500/15 p-3 text-sm">
          Máy này chưa có nơi giữ khóa an toàn nên WebCRM không lưu mật khẩu. Trên Ubuntu, hãy cài và mở khóa GNOME Keyring rồi mở lại WebCRM.
        </p>
      )}

      <div className="mb-3 flex items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold">Mật khẩu đã lưu{list.items.length > 0 && ` (${list.items.length})`}</h3>
        <div className="w-64"><SearchField label="Tìm trang hoặc tài khoản" value={text} onChange={setText} /></div>
        <button type="button" disabled={!list.available} className={`${BUTTON} flex items-center gap-1.5 disabled:opacity-50`} onClick={() => setEditing('new')}><Plus className="size-4" aria-hidden />Thêm</button>
      </div>
      {message && <p ref={notice} role={message.bad ? 'alert' : 'status'} className={`mb-3 text-sm break-words ${message.bad ? 'text-red-700 dark:text-red-400' : ''}`}>{message.text}</p>}

      {list.items.length > 0 && <Card><SecurityCheck report={report} onCheck={() => void passwords.check().then(setReport)} /></Card>}
      <Card>
        {groups.map(([site, items]) => <Site key={`${site}${wanted && '?'}`} site={site} items={items} report={report} startOpen={wanted !== '' && groups.length <= 3} onEdit={(item) => void passwords.edit(item.id).then((ok) => { if (ok) setEditing(item); }, fail)} onError={fail} />)}
        {groups.length === 0 && <EmptyState icon={KeyRound} text={list.items.length ? 'Không tìm thấy tài khoản nào.' : 'Chưa có mật khẩu nào. Hãy đăng nhập vào một trang, hoặc nhập từ trình duyệt cũ ở bên dưới.'} />}
      </Card>

      <Card>
        <Row label="Nhập từ trình duyệt khác" note="Nhận file CSV xuất từ Edge, Chrome, Cốc Cốc, Firefox, Safari.">
          <button type="button" disabled={!list.available} className={`${BUTTON} disabled:opacity-50`} onClick={() => run(passwords.importCsv())}>Chọn file…</button>
        </Row>
        <Row label="Xuất mật khẩu" note="Phải nhập mật khẩu đăng nhập máy. File xuất ra không được mã hóa, ai mở cũng đọc được.">
          <button type="button" disabled={list.items.length === 0} className={`${BUTTON} disabled:opacity-50`} onClick={() => run(passwords.exportCsv())}>Xuất file…</button>
        </Row>
      </Card>

      {list.never.length > 0 && (
        <Card title="Trang không bao giờ hỏi lưu">
          <ul className="max-h-60 overflow-y-auto py-2">
            {list.never.map((origin) => (
              <li key={origin} className="flex h-10 items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm">{new URL(origin).host}</span>
                <IconButton icon={Trash2} label={`Hỏi lại ở ${new URL(origin).host}`} onClick={() => void passwords.allowSite(origin)} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      <p className="px-1 text-xs text-slate-600 dark:text-slate-400">
        Mật khẩu được mã hóa và chỉ nằm trên máy này, trong hồ sơ này, không gửi đi đâu. Muốn xem, chép, sửa hoặc xuất thì phải nhập mật khẩu đăng nhập máy tính, nên đừng cho người khác biết mật khẩu đó.
      </p>
      {editing && <Editor item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function SecurityCheck({ report, onCheck }: { report: PasswordReport | null; onCheck: () => void }) {
  const found = report && [
    report.reused.length && `${report.reused.length} mật khẩu dùng chung ở nhiều trang`,
    report.weak.length && `${report.weak.length} mật khẩu yếu`,
    report.unreadable.length && `${report.unreadable.length} mật khẩu không mở khóa được`
  ].filter(Boolean);
  const note = !found ? 'Tìm mật khẩu yếu hoặc dùng chung ở nhiều trang. Việc kiểm tra chạy ngay trên máy.'
    : found.length ? `Có ${found.join(', ')}. Các tài khoản này được đánh dấu bên dưới.` : 'Không thấy mật khẩu yếu hay dùng chung.';
  return <Row label="Kiểm tra độ an toàn" note={note}><button type="button" className={BUTTON} onClick={onCheck}>Kiểm tra</button></Row>;
}

interface SiteProps {
  site: string; items: SavedPassword[]; report: PasswordReport | null; startOpen: boolean;
  onEdit: (item: SavedPassword) => void; onError: (reason: unknown) => void;
}

function Site({ site, items, report, startOpen, onEdit, onError }: SiteProps) {
  const [open, setOpen] = useState(startOpen);
  const icon = items.find((i) => i.icon)?.icon;
  const marked = report && items.some(({ id }) => [...report.weak, ...report.reused, ...report.unreadable].includes(id));
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-15 w-full items-center gap-3 py-2 text-left">
        {icon ? <img src={icon} alt="" className="size-5 shrink-0 object-contain" /> : <Globe className="size-5 shrink-0 text-slate-500" aria-hidden />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{site}</span>
          <span className="block text-xs text-slate-600 dark:text-slate-400">{items.length} tài khoản{marked && <span className="text-amber-800 dark:text-amber-300">, nên đổi mật khẩu</span>}</span>
        </span>
        <ChevronRight className={`size-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden />
      </button>
      {open && <ul className="pb-2 pl-8">{items.map((item) => <Account key={`${item.id}-${item.updatedAt}`} item={item} report={report} onEdit={onEdit} onError={onError} />)}</ul>}
    </div>
  );
}

function Account({ item, report, onEdit, onError }: { item: SavedPassword; report: PasswordReport | null; onEdit: (item: SavedPassword) => void; onError: (reason: unknown) => void }) {
  const [password, setPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (password === null) return;
    const timer = setTimeout(() => setPassword(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [password]);
  const name = item.username || 'Không có tên đăng nhập';
  const { passwords } = window.webcrm;
  const problems = report && [report.weak.includes(item.id) && 'Yếu', report.reused.includes(item.id) && 'Dùng chung', report.unreadable.includes(item.id) && 'Không mở khóa được'].filter(Boolean).join(', ');
  const copy = (): void => void passwords.copy(item.id).then((done) => {
    setCopied(done);
    if (done) setTimeout(() => setCopied(false), 3000);
  }, onError);
  return (
    <li className="flex min-h-12 items-center gap-1 py-1">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm select-text">{name}</p>
        <p className="truncate text-xs text-slate-600 dark:text-slate-400">
          <span className={password === null ? '' : 'font-mono text-sm text-slate-800 select-text dark:text-slate-100'}>{password ?? '••••••••'}</span>
          {item.host !== item.site && <span> · {item.host}</span>}
          {problems && <span className="text-amber-800 dark:text-amber-300"> · {problems}</span>}
          {copied && <span role="status"> · Đã chép, tự xóa sau 1 phút</span>}
        </p>
      </div>
      <IconButton icon={password === null ? Eye : EyeOff} label={`${password === null ? 'Hiện' : 'Ẩn'} mật khẩu của ${name}`} onClick={() => { if (password === null) passwords.reveal(item.id).then(setPassword, onError); else setPassword(null); }} />
      <IconButton icon={Copy} label={`Chép mật khẩu của ${name}`} onClick={copy} />
      <IconButton icon={Pencil} label={`Sửa ${name}`} onClick={() => onEdit(item)} />
      <IconButton icon={Trash2} label={`Xóa ${name}`} onClick={() => void passwords.remove(item.id).catch(onError)} />
    </li>
  );
}

function Editor({ item, onClose }: { item: SavedPassword | null; onClose: () => void }) {
  const [address, setAddress] = useState(item?.origin ?? '');
  const [username, setUsername] = useState(item?.username ?? '');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const { passwords } = window.webcrm;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    passwords.save({ address, username, ...(item ? { id: item.id } : {}), ...(password || !item ? { password } : {}) })
      .then(onClose, (reason: unknown) => setError(errorText(reason)));
  };
  return (
    <Dialog title={item ? 'Sửa mật khẩu' : 'Thêm mật khẩu'} onClose={onClose}>
      <form onSubmit={submit} className="mt-4 space-y-3 text-sm">
        <label className="block">Trang web<input autoFocus={!item} className={`${FIELD} mt-1`} value={address} maxLength={2000} placeholder="facebook.com" spellCheck={false} onChange={(e) => setAddress(e.target.value)} /></label>
        <label className="block">Tên đăng nhập hoặc email<input className={`${FIELD} mt-1`} value={username} maxLength={500} autoComplete="off" spellCheck={false} onChange={(e) => setUsername(e.target.value)} /></label>
        <div>
          <label htmlFor="mat-khau-luu">Mật khẩu</label>
          <div className="mt-1 flex items-center gap-1">
            <input id="mat-khau-luu" className={FIELD} type={visible ? 'text' : 'password'} value={password} maxLength={1000} autoComplete="new-password" placeholder={item ? 'Để trống nếu không đổi' : ''} onChange={(e) => setPassword(e.target.value)} />
            <IconButton icon={visible ? EyeOff : Eye} label={visible ? 'Ẩn mật khẩu đang gõ' : 'Hiện mật khẩu đang gõ'} onClick={() => setVisible(!visible)} />
            <IconButton icon={WandSparkles} label="Tạo mật khẩu mạnh" onClick={() => void passwords.generate().then((made) => { setPassword(made); setVisible(true); })} />
          </div>
          {item && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Sửa ở đây không đổi mật khẩu trên website.</p>}
        </div>
        {error && <p role="alert" className="text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={BUTTON} onClick={onClose}>Hủy</button>
          <button type="submit" className={PRIMARY}>Lưu</button>
        </div>
      </form>
    </Dialog>
  );
}
