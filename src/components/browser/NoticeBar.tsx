import { Info, X } from 'lucide-react';
import { showSettingsSection } from '../../pages/settings-section';
import { showPanel } from '../../stores/panel-store';
import { useBrowserStore } from '../../stores/browser-store';

/** Nằm trong khung giao diện nên trang web tự dời xuống, không bị che. */
export function NoticeBar() {
  const notices = useBrowserStore((s) => s.notices);
  return notices.map((notice) => (
    <div key={notice.id} role="status" className="flex h-9 items-center gap-2 border-t border-blue-900/10 bg-blue-50 px-3 text-sm text-slate-700 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200">
      <Info className="size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
      <span className="truncate" title={notice.popupUrl}>{notice.text}</span>
      {notice.popupUrl && (
        <button type="button" className="shrink-0 rounded px-2 py-0.5 font-medium text-blue-700 hover:bg-blue-600/10 dark:text-blue-300" onClick={() => void window.webcrm.openPopup(notice.id)}>
          Mở
        </button>
      )}
      {notice.panel && (
        <button type="button" className="shrink-0 rounded px-2 py-0.5 font-medium text-blue-700 hover:bg-blue-600/10 dark:text-blue-300" onClick={() => { showPanel(notice.panel!); void window.webcrm.dismissNotice(notice.id); }}>
          Xem
        </button>
      )}
      {notice.update && (
        <button type="button" className="shrink-0 rounded px-2 py-0.5 font-medium text-blue-700 hover:bg-blue-600/10 dark:text-blue-300" onClick={() => {
          if (notice.update === 'open') void window.webcrm.updates.open();
          else showSettingsSection('about');
          void window.webcrm.dismissNotice(notice.id);
        }}>
          {notice.update === 'open' ? 'Cập nhật ngay' : 'Xem'}
        </button>
      )}
      <button type="button" aria-label="Ẩn thông báo" className="ml-auto grid size-6 place-items-center rounded hover:bg-black/10 dark:hover:bg-white/10" onClick={() => void window.webcrm.dismissNotice(notice.id)}>
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  ));
}
