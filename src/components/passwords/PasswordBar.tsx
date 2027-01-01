import { KeyRound, X } from 'lucide-react';
import { useState } from 'react';
import type { PasswordAnswer, PasswordPrompt } from '../../../shared/passwords';
import { useBrowserStore } from '../../stores/browser-store';
import { errorText } from '../../utils/errors';

const BUTTON = 'shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium';

/** Hỏi lưu mật khẩu, nằm trong khung trình duyệt như câu hỏi về quyền. */
export function PasswordBar() {
  const prompt = useBrowserStore((s) => s.passwords.prompt);
  return prompt && <Question key={prompt.id} {...prompt} />;
}

function Question({ id, host, username, update }: PasswordPrompt) {
  const [name, setName] = useState(username);
  const [error, setError] = useState('');
  const answer = (reply: PasswordAnswer) => (): void => {
    window.webcrm.passwords.answer(id, reply, name).catch((reason: unknown) => setError(errorText(reason)));
  };
  return (
    <div role="alertdialog" aria-label="Lưu mật khẩu" className="border-t border-blue-900/10 bg-white px-3 text-sm text-slate-800 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
      <div className="flex min-h-12 flex-wrap items-center gap-2 py-1.5">
        <KeyRound className="size-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
        <p className="min-w-40 flex-1 break-words">{update ? 'Cập nhật' : 'Lưu'} mật khẩu cho <strong className="font-semibold">{host}</strong>?</p>
        <input
          aria-label="Tên đăng nhập" placeholder="Tên đăng nhập" value={name} maxLength={500} spellCheck={false} onChange={(e) => setName(e.target.value)}
          className="h-8 w-52 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-sm select-text dark:border-slate-600 dark:bg-slate-900"
        />
        <button type="button" className={`${BUTTON} bg-slate-500/15 hover:bg-slate-500/25`} onClick={answer('never')}>Không bao giờ</button>
        <button type="button" className={`${BUTTON} bg-blue-600 text-white hover:bg-blue-700`} onClick={answer('save')}>{update ? 'Cập nhật' : 'Lưu'}</button>
        <button type="button" title="Để sau, lần tới hỏi lại" aria-label="Để sau, lần tới hỏi lại" className="grid size-7 shrink-0 place-items-center rounded hover:bg-black/10 dark:hover:bg-white/10" onClick={answer('dismiss')}>
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {error && <p role="alert" className="pb-2 text-red-700 dark:text-red-400">{error}</p>}
    </div>
  );
}
