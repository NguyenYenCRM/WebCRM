import { TriangleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { PageRequest, RequestAnswer } from '../../../shared/tools';
import { useBrowserStore } from '../../stores/browser-store';
import { Dialog } from '../browser/Dialog';
import { BUTTON } from '../settings/Controls';

const PRIMARY = 'shrink-0 rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60';
const INPUT = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 select-text dark:border-slate-600 dark:bg-slate-900';
type Ask<K extends PageRequest['kind']> = { request: Extract<PageRequest, { kind: K }>; answer: (value: RequestAnswer) => void };

/** Câu hỏi của trang đang mở. Đóng hộp thoại là từ chối. */
export function RequestDialog() {
  const request = useBrowserStore((s) => s.request);
  if (!request) return null;
  const answer = (value: RequestAnswer): void => {
    void window.webcrm.tools.answer(request.id, value).then(() => window.webcrm.command('focus-page'));
  };
  return request.kind === 'screen'
    ? <ScreenPicker key={request.id} request={request} answer={answer} />
    : <Login key={request.id} request={request} answer={answer} />;
}

function ScreenPicker({ request, answer }: Ask<'screen'>) {
  const [source, setSource] = useState('');
  const [audio, setAudio] = useState(false);
  const group = (kind: 'screen' | 'window', title: string) => {
    const list = request.sources.filter((s) => s.kind === kind);
    return list.length > 0 && (
      <>
        <h3 className="mt-4 mb-2 text-sm font-semibold">{title}</h3>
        <div role="radiogroup" aria-label={title} className="grid grid-cols-2 gap-3">
          {list.map(({ id, name, thumbnail }) => (
            <button key={id} type="button" role="radio" aria-checked={id === source} onClick={() => setSource(id)} className={`rounded-xl border p-2 text-left ${id === source ? 'border-blue-600 ring-2 ring-blue-600/40 dark:border-blue-400' : 'border-slate-200 hover:bg-slate-500/10 dark:border-white/10'}`}>
              <span className="grid h-28 place-items-center overflow-hidden rounded-lg bg-slate-500/15">{thumbnail && <img src={thumbnail} alt="" className="max-h-full max-w-full" />}</span>
              <span className="mt-1.5 block truncate text-xs" title={name}>{name}</span>
            </button>
          ))}
        </div>
      </>
    );
  };
  return (
    <Dialog title="Chia sẻ màn hình" onClose={() => answer(null)}>
      <p className="mt-1 text-sm"><strong className="font-semibold">{request.host}</strong> muốn xem màn hình của bạn. Chọn phần bạn cho xem; mọi thứ hiện trong phần đó đều được gửi đi.</p>
      {group('screen', 'Cả màn hình')}
      {group('window', 'Một cửa sổ')}
      <div className="sticky -bottom-5 -mx-5 -mb-5 mt-5 flex items-center justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3 dark:border-white/10 dark:bg-slate-800">
        {request.canShareAudio && <label className="mr-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={audio} onChange={(e) => setAudio(e.target.checked)} className="size-4 accent-blue-600" />Cả tiếng của máy</label>}
        <button type="button" className={BUTTON} onClick={() => answer(null)}>Không chia sẻ</button>
        <button type="button" className={PRIMARY} disabled={!source} onClick={() => answer({ source, audio })}>Chia sẻ</button>
      </div>
    </Dialog>
  );
}

function Login({ request, answer }: Ask<'login'>) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    answer({ username, password });
  };
  return (
    <Dialog title="Đăng nhập" onClose={() => answer(null)}>
      <p className="mt-1 text-sm">{request.proxy ? 'Máy chủ proxy' : 'Website'} <strong className="font-semibold">{request.host}</strong> đòi tên và mật khẩu.</p>
      {!request.secure && <p className="mt-3 flex gap-2 rounded-xl bg-amber-500/15 p-3 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />Kết nối này không được mã hóa. Người khác trong mạng có thể đọc được mật khẩu.</p>}
      <form onSubmit={submit} className="mt-4 space-y-3 text-sm">
        <label className="block">Tên đăng nhập<input autoFocus autoComplete="off" maxLength={1000} value={username} onChange={(e) => setUsername(e.target.value)} className={INPUT} /></label>
        <label className="block">Mật khẩu<input type="password" autoComplete="off" maxLength={1000} value={password} onChange={(e) => setPassword(e.target.value)} className={INPUT} /></label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className={BUTTON} onClick={() => answer(null)}>Hủy</button>
          <button type="submit" className={PRIMARY}>Đăng nhập</button>
        </div>
      </form>
    </Dialog>
  );
}
