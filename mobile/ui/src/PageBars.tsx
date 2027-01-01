import { KeyRound, Languages, LoaderCircle, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { isSource, languageName, SOURCES, type Source } from '../../../shared/translate';
import { PasswordField } from './AccountPanel';
import { IconButton } from './Bars';
import { formatSize, hostOf, type Tab } from './model';
import type { PasswordBar } from './passwords';
import { answerPassword, barsOf, changeSettings, pageOf, useStore } from './store';

/** Các thanh hỏi nằm giữa thanh địa chỉ và trang web, nên không che trang. */
export function PageBars({ tab }: { tab: Tab }) {
  const { passwords, translation } = barsOf(useStore(), tab.id);
  if (!tab.live || tab.error) return null;
  return (
    <>
      {passwords && <Passwords key={`${passwords.kind} ${passwords.origin}`} id={tab.id} bar={passwords} />}
      {translation.bar && translation.status !== 'none' && <Translate key={`${tab.id} ${translation.source}`} id={tab.id} />}
    </>
  );
}

const Bar = ({ label, icon, text, children, onClose }: { label: string; icon: ReactNode; text: ReactNode; children?: ReactNode; onClose(): void }) => (
  <section className="page-bar" aria-label={label}>
    <div className="page-bar-head">{icon}<div className="grow">{text}</div><IconButton label={`Ẩn: ${label}`} small onClick={onClose}><X /></IconButton></div>
    {children && <div className="page-bar-actions">{children}</div>}
  </section>
);

function Passwords({ id, bar }: { id: string; bar: PasswordBar }) {
  const [username, setUsername] = useState(bar.kind === 'save' ? bar.username : '');
  const icon = <KeyRound size={20} aria-hidden />;
  const close = (): void => answerPassword('dismiss');
  const logins = pageOf(id)?.logins;
  if (bar.kind === 'generate') {
    return <Bar label="Tạo mật khẩu" icon={icon} text="Dùng một mật khẩu mạnh do WebCRM tạo?" onClose={close}><button type="button" className="main" onClick={() => logins?.generate()}>Tạo và điền</button></Bar>;
  }
  if (bar.kind === 'choose') {
    return (
      <Bar label="Điền mật khẩu" icon={icon} text="Điền tài khoản đã lưu" onClose={close}>
        {bar.logins.slice(0, 20).map((l) => <button key={l.id} type="button" onClick={() => logins?.fill(l)}>{l.username || '(không có tên)'}{l.origin === bar.origin ? '' : ` · ${hostOf(l.origin)}`}</button>)}
      </Bar>
    );
  }
  return (
    <Bar label="Lưu mật khẩu" icon={icon} text={<>{bar.update ? 'Cập nhật' : 'Lưu'} mật khẩu cho <b className="break">{hostOf(bar.origin)}</b>?</>} onClose={close}>
      <input aria-label="Tên đăng nhập" placeholder="Tên đăng nhập" value={username} autoCapitalize="none" autoCorrect="off" maxLength={500} onChange={(e) => setUsername(e.target.value)} />
      <PasswordField label="Mật khẩu" value={bar.password} onChange={() => undefined} readOnly autoComplete="off" />
      <button type="button" onClick={() => answerPassword('never')}>Không bao giờ</button>
      <button type="button" className="main" onClick={() => answerPassword('save', username)}>{bar.update ? 'Cập nhật' : 'Lưu'}</button>
    </Bar>
  );
}

function Translate({ id }: { id: string }) {
  const s = useStore();
  const { source: found, target, status, progress, bytes, error } = barsOf(s, id).translation;
  const { translateAlways: always, translateNever: never, translateMode: mode } = s.settings;
  const [chosen, setChosen] = useState<Source | null>(null);
  useEffect(() => setChosen(null), [found]);
  const work = pageOf(id)?.translation;
  const source = chosen ?? found;
  const close = (): void => work?.bar(false);
  const isAlways = source !== null && (mode === 'auto' || always.includes(source));
  if (status === 'offer' || status === 'error') {
    return (
      <Bar label="Dịch trang" icon={<Languages size={20} aria-hidden />} onClose={close} text={(
        <>{status === 'error' ? <span role="alert" className="danger">{error} </span> : 'Trang này viết bằng '}
          <select aria-label="Ngôn ngữ của trang" value={source ?? ''} onChange={(e) => { if (isSource(e.target.value)) setChosen(e.target.value); }}>
            {source === null && <option value="">chọn ngôn ngữ</option>}
            {SOURCES.filter((l) => l !== target).map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
          </select></>
      )}>
        {source && !isAlways && status === 'offer' && (
          <>
            <button type="button" onClick={() => { changeSettings({ translateNever: [...new Set([...never, source])], translateAlways: always.filter((l) => l !== source) }); close(); }}>Không hỏi nữa</button>
            <button type="button" onClick={() => { changeSettings({ translateAlways: [...new Set([...always, source])], translateNever: never.filter((l) => l !== source) }); void work?.start(source); }}>Luôn dịch</button>
          </>
        )}
        <button type="button" className="main" disabled={!source} onClick={() => source && void work?.start(source)}>{status === 'error' ? 'Thử lại' : `Dịch sang ${languageName(target)}`}</button>
      </Bar>
    );
  }
  const busy = status !== 'done';
  return (
    <Bar label="Dịch trang" icon={busy ? <LoaderCircle size={20} className="spin" aria-hidden /> : <Languages size={20} aria-hidden />} onClose={close} text={(
      <span role="status">{status === 'downloading'
        ? `Đang tải bộ ngôn ngữ, chỉ cần một lần${bytes ? ` (${formatSize(bytes)})` : ''}… ${Math.round(progress * 100)}%`
        : `${busy ? 'Đang dịch' : 'Đã dịch'} từ ${source ? languageName(source) : ''} sang ${languageName(target)}${busy ? '…' : '.'}`}</span>
    )}>
      <button type="button" onClick={() => void work?.restore()}>{status === 'downloading' ? 'Hủy' : 'Xem bản gốc'}</button>
    </Bar>
  );
}
