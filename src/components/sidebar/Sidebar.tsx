import { Bookmark, Clock, Download, House, Settings, Sparkles, User, type LucideIcon } from 'lucide-react';
import { useActiveTab } from '../../stores/browser-store';
import { openDialog } from '../../stores/dialog-store';
import { togglePanel, usePanelStore } from '../../stores/panel-store';

/** Bề rộng theo rem, để đổi cùng cỡ giao diện. */
export const SIDEBAR_REM = 3;

export function Sidebar() {
  const panel = usePanelStore((s) => s.panel);
  const page = useActiveTab()?.page;
  const { command } = window.webcrm;
  return (
    <nav aria-label="Thanh bên" style={{ width: `${SIDEBAR_REM}rem` }} className="flex h-full shrink-0 flex-col items-center gap-1 border-r border-slate-200 bg-slate-50 py-2 dark:border-white/10 dark:bg-slate-900">
      <Item icon={House} label="Trang chủ" onClick={() => void command('home')} />
      <Item icon={Bookmark} label="Dấu trang" active={panel === 'bookmarks'} onClick={() => togglePanel('bookmarks')} />
      <Item icon={Clock} label="Lịch sử" active={panel === 'history'} onClick={() => togglePanel('history')} />
      <Item icon={Download} label="Tải xuống" active={panel === 'downloads'} onClick={() => togglePanel('downloads')} />
      <Item icon={Sparkles} label="Trợ lý AI" active={panel === 'ai'} onClick={() => togglePanel('ai')} />
      <span className="flex-1" />
      <Item icon={User} label="Hồ sơ" onClick={() => openDialog('open-profiles')} />
      <Item icon={Settings} label="Cài đặt" active={page === 'settings'} onClick={() => void command('open-settings')} />
    </nav>
  );
}

function Item({ icon: Icon, label, active = false, onClick }: { icon: LucideIcon; label: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`grid size-9 shrink-0 place-items-center rounded-lg ${active ? 'bg-blue-600/15 text-blue-700 dark:bg-blue-400/20 dark:text-blue-300' : 'text-slate-600 hover:bg-slate-500/10 dark:text-slate-300'}`}
    >
      <Icon className="size-5" aria-hidden />
    </button>
  );
}
