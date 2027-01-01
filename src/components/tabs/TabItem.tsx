import { Globe, LoaderCircle, Moon, Volume2, VolumeX, X } from 'lucide-react';
import type { PointerEvent } from 'react';
import type { TabState } from '../../../shared/types';

interface Props {
  tab: TabState;
  active: boolean;
  dragging: boolean;
  /** Vạch màu của nhóm, hoặc rỗng. */
  groupLine: string;
  onPointerDown: (event: PointerEvent<HTMLDivElement>, tab: TabState) => void;
}

export function TabItem({ tab, active, dragging, groupLine, onPointerDown }: Props) {
  const { tabCommand } = window.webcrm;
  const icon = tab.loading
    ? <LoaderCircle className="size-4 shrink-0 animate-spin text-blue-600 dark:text-blue-400" aria-label="Đang tải" />
    : tab.favicon
      ? <img src={tab.favicon} alt="" className="size-4 shrink-0" draggable={false} />
      : tab.url
        ? <Globe className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />
        : <img src="/logo-small.svg" alt="" className="size-4 shrink-0" draggable={false} />;

  return (
    <div
      role="tab"
      data-tab-id={tab.id}
      aria-selected={active}
      aria-label={tab.title}
      tabIndex={active ? 0 : -1}
      title={tab.asleep ? `${tab.title}\nĐang ngủ, bấm để tải lại` : tab.title}
      data-after-tab={tab.id}
      onPointerDown={(e) => onPointerDown(e, tab)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') void tabCommand('activate', tab.id);
      }}
      onAuxClick={(e) => {
        if (e.button === 1) void tabCommand('close', tab.id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        void tabCommand('show-menu', tab.id);
      }}
      className={[
        'no-drag group flex h-8 items-center gap-2 rounded-lg text-[0.8125rem] transition-colors',
        tab.pinned ? 'w-9 shrink-0 justify-center' : 'min-w-14 max-w-56 flex-1 basis-56 pr-1 pl-2.5',
        active
          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
          : 'text-slate-700 hover:bg-white/50 dark:text-slate-300 dark:hover:bg-white/5',
        groupLine ? `border-b-2 ${groupLine}` : '',
        dragging ? 'opacity-70' : tab.asleep && !active ? 'opacity-75' : ''
      ].join(' ')}
    >
      {tab.pinned && (tab.audible || tab.muted) && !tab.loading ? null : icon}
      {!tab.pinned && <span className="min-w-0 flex-1 truncate">{tab.title}</span>}
      {tab.asleep && !tab.pinned && <Moon className="size-3 shrink-0" aria-label="Đang ngủ" />}
      {(tab.audible || tab.muted) && (
        <button
          type="button"
          aria-label={tab.muted ? 'Bật tiếng tab' : 'Tắt tiếng tab'}
          title={tab.muted ? 'Bật tiếng tab' : 'Tắt tiếng tab'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => void tabCommand('toggle-mute', tab.id)}
          className="grid size-5 shrink-0 place-items-center rounded hover:bg-black/10 dark:hover:bg-white/15"
        >
          {tab.muted ? <VolumeX className="size-3.5" aria-hidden /> : <Volume2 className="size-3.5" aria-hidden />}
        </button>
      )}
      {!tab.pinned && (
        <button
          type="button"
          aria-label="Đóng tab"
          title="Đóng tab"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => void tabCommand('close', tab.id)}
          className={`grid size-5 shrink-0 place-items-center rounded hover:bg-black/10 focus-visible:opacity-100 dark:hover:bg-white/15 ${active ? '' : 'opacity-0 group-hover:opacity-100'}`}
        >
          <X className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}
