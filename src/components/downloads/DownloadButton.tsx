import { Download } from 'lucide-react';
import { useBrowserStore } from '../../stores/browser-store';
import { togglePanel, usePanelStore } from '../../stores/panel-store';

const LENGTH = 2 * Math.PI * 14;

/** Nút tải xuống, kèm vòng tiến độ khi có file đang tải. */
export function DownloadButton() {
  const { count, progress } = useBrowserStore((s) => s.downloading);
  const open = usePanelStore((s) => s.panel === 'downloads');
  const label = count > 0 ? `Tải xuống, đang tải ${count} file` : 'Tải xuống';
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={open} onClick={() => togglePanel('downloads')} className={`no-drag relative grid size-8 shrink-0 place-items-center rounded-lg text-slate-700 hover:bg-blue-600/10 dark:text-slate-200 dark:hover:bg-white/10 ${open ? 'bg-blue-600/10 dark:bg-white/10' : ''}`}>
      <Download className={count > 0 ? 'size-4 text-blue-600 dark:text-blue-400' : 'size-[18px]'} aria-hidden />
      {count > 0 && (
        <svg viewBox="0 0 32 32" className={`absolute inset-0 -rotate-90 text-blue-600 dark:text-blue-400 ${progress === null ? 'animate-spin' : ''}`} aria-hidden>
          <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={LENGTH} strokeDashoffset={LENGTH * (1 - (progress ?? 0.25))} />
        </svg>
      )}
    </button>
  );
}
