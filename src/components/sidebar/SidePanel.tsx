import { Bookmark, Clock, Download, X } from 'lucide-react';
import type { Panel } from '../../../shared/types';
import { showPanel } from '../../stores/panel-store';
import { BookmarksPanel } from '../bookmarks/BookmarksPanel';
import { IconButton } from '../browser/IconButton';
import { DownloadsPanel } from '../downloads/DownloadsPanel';
import { HistoryPanel } from '../history/HistoryPanel';

/** 340 px ở cỡ giao diện 100%. */
export const PANEL_REM = 21.25;

const PANELS = [
  { id: 'bookmarks', label: 'Dấu trang', icon: Bookmark, View: BookmarksPanel },
  { id: 'history', label: 'Lịch sử', icon: Clock, View: HistoryPanel },
  { id: 'downloads', label: 'Tải xuống', icon: Download, View: DownloadsPanel }
] as const;

/** Nằm cạnh trang web, không đè lên: trang tự thu hẹp theo. */
export function SidePanel({ panel }: { panel: Panel }) {
  const { View } = PANELS.find((p) => p.id === panel)!;
  return (
    <aside
      aria-label="Bảng bên"
      style={{ width: `${PANEL_REM}rem` }}
      className="flex h-full shrink-0 flex-col border-r border-slate-200 bg-slate-50 text-slate-800 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100"
    >
      <div className="flex items-center gap-1 border-b border-slate-200 p-2 dark:border-white/10">
        <div role="tablist" aria-label="Chọn bảng" className="flex min-w-0 flex-1 gap-1">
          {PANELS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === panel}
              onClick={() => showPanel(id)}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-2 text-[0.8125rem] whitespace-nowrap ${id === panel ? 'bg-blue-600/10 font-medium text-blue-800 dark:bg-blue-400/15 dark:text-blue-200' : 'hover:bg-slate-500/10'}`}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <IconButton icon={X} label="Đóng bảng" onClick={() => showPanel(null)} />
      </div>
      <View />
    </aside>
  );
}
