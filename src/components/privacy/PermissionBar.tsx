import { X } from 'lucide-react';
import { useBrowserStore } from '../../stores/browser-store';
import { PERMISSIONS } from './labels';

const BUTTON = 'shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium';

/** Nằm trong khung trình duyệt, không nằm trên trang, nên website không giả mạo hay che được. */
export function PermissionBar() {
  const prompt = useBrowserStore((s) => s.permissionPrompt);
  if (!prompt) return null;
  const answer = (reply: 'allow' | 'deny' | 'dismiss') => (): void => void window.webcrm.permissions.answer(prompt.id, reply);
  const Icon = PERMISSIONS[prompt.permissions[0]!].icon;
  const wanted = prompt.permissions.map((p) => PERMISSIONS[p].request).join(' và ');
  return (
    <div role="alertdialog" aria-label="Yêu cầu quyền" className="flex min-h-12 items-center gap-2 border-t border-blue-900/10 bg-white px-3 text-sm text-slate-800 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
      <Icon className="size-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
      <p className="min-w-0 flex-1 py-2 break-words"><strong className="font-semibold">{prompt.host}</strong> muốn {wanted}.</p>
      <button type="button" className={`${BUTTON} bg-slate-500/15 hover:bg-slate-500/25`} onClick={answer('deny')}>Chặn</button>
      <button type="button" className={`${BUTTON} bg-blue-600 text-white hover:bg-blue-700`} onClick={answer('allow')}>Cho phép</button>
      <button type="button" title="Để sau, lần tới hỏi lại" aria-label="Để sau, lần tới hỏi lại" className="grid size-7 shrink-0 place-items-center rounded hover:bg-black/10 dark:hover:bg-white/10" onClick={answer('dismiss')}>
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
