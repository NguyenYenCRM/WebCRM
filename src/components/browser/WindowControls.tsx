import { Copy, Minus, Square, X } from 'lucide-react';
import { useBrowserStore } from '../../stores/browser-store';

const BASE = 'no-drag grid h-10 w-11 place-items-center text-slate-700 dark:text-slate-200';

/** Nút cửa sổ cho Windows và Linux. macOS dùng ba nút gốc của hệ thống. */
export function WindowControls() {
  const maximized = useBrowserStore((s) => s.maximized);
  const { command } = window.webcrm;
  return (
    <div className="flex shrink-0 self-start">
      <button type="button" aria-label="Thu nhỏ" title="Thu nhỏ" className={`${BASE} hover:bg-black/10 dark:hover:bg-white/10`} onClick={() => void command('minimize')}>
        <Minus className="size-4" aria-hidden />
      </button>
      <button type="button" aria-label={maximized ? 'Khôi phục' : 'Phóng to'} title={maximized ? 'Khôi phục' : 'Phóng to'} className={`${BASE} hover:bg-black/10 dark:hover:bg-white/10`} onClick={() => void command('toggle-maximize')}>
        {maximized ? <Copy className="size-3.5 -scale-x-100" aria-hidden /> : <Square className="size-3.5" aria-hidden />}
      </button>
      <button type="button" aria-label="Đóng cửa sổ" title="Đóng cửa sổ" className={`${BASE} hover:bg-red-600 hover:text-white`} onClick={() => void command('close-window')}>
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
