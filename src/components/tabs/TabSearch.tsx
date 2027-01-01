import { Clock, Globe, Moon, X } from 'lucide-react';
import { useEffect, useState, type KeyboardEvent } from 'react';
import type { ClosedTabInfo } from '../../../shared/tools';
import { useBrowserStore } from '../../stores/browser-store';
import { displayUrl } from '../../utils/display-url';
import { fold } from '../../utils/fold';
import { Dialog } from '../browser/Dialog';

/** Tìm trong các tab đang mở của cửa sổ này và các tab vừa đóng. */
export function TabSearch({ onClose }: { onClose: () => void }) {
  const { tabs, groups, activeTabId } = useBrowserStore();
  const [closed, setClosed] = useState<ClosedTabInfo[]>([]);
  const [text, setText] = useState('');
  const [selected, setSelected] = useState(0);
  useEffect(() => void window.webcrm.tools.closedTabs().then(setClosed), [tabs.length]);

  const words = fold(text).split(/\s+/).filter(Boolean);
  const match = (...parts: string[]): boolean => words.every((w) => fold(parts.join(' ')).includes(w));
  const open = tabs.map((tab) => ({ tab, group: groups.find((g) => g.id === tab.group) })).filter(({ tab, group }) => match(tab.title, displayUrl(tab.url), group?.name ?? ''));
  const gone = closed.filter((t) => match(t.title, displayUrl(t.url)));
  const count = open.length + gone.length;
  const at = Math.min(selected, count - 1);

  const go = (index: number): void => {
    const chosen = open[index];
    const old = gone[index - open.length];
    onClose();
    if (chosen) void window.webcrm.tabCommand('activate', chosen.tab.id);
    else if (old) void window.webcrm.tools.reopenTab(old.id);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.nativeEvent.isComposing || count === 0) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      go(at);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected((at + (e.key === 'ArrowDown' ? 1 : -1) + count) % count);
    }
  };
  const row = (index: number): string => `flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left ${index === at ? 'bg-blue-600/15 dark:bg-blue-400/20' : 'hover:bg-slate-500/10'}`;

  return (
    <Dialog title="Tìm tab" onClose={onClose}>
      <input autoFocus type="search" aria-label="Tìm theo tên hoặc địa chỉ" placeholder="Tìm theo tên hoặc địa chỉ" value={text} onKeyDown={onKeyDown} onChange={(e) => { setText(e.target.value); setSelected(0); }} className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm select-text dark:border-slate-600 dark:bg-slate-900" />
      {count === 0 && <p role="status" className="py-6 text-center text-sm">Không có tab nào khớp.</p>}
      {open.length > 0 && <h3 className="mt-4 mb-1 px-3 text-xs font-semibold text-slate-600 dark:text-slate-400">Đang mở ({open.length})</h3>}
      <ul>
        {open.map(({ tab, group }, i) => (
          <li key={tab.id} className="group relative">
            <button type="button" className={`${row(i)} pr-10`} onClick={() => go(i)} aria-current={tab.id === activeTabId || undefined}>
              {tab.asleep ? <Moon className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-label="Đang ngủ" /> : tab.favicon ? <img src={tab.favicon} alt="" className="size-4 shrink-0" /> : <Globe className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{tab.title}</span>
                <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{[group?.name, tab.url ? displayUrl(tab.url) : ''].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
            <button type="button" aria-label={`Đóng ${tab.title}`} title="Đóng tab" onClick={() => void window.webcrm.tabCommand('close', tab.id)} className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded hover:bg-black/10 dark:hover:bg-white/15">
              <X className="size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {gone.length > 0 && <h3 className="mt-4 mb-1 px-3 text-xs font-semibold text-slate-600 dark:text-slate-400">Vừa đóng</h3>}
      <ul>
        {gone.map((t, i) => (
          <li key={t.id}>
            <button type="button" className={row(open.length + i)} onClick={() => go(open.length + i)}>
              <Clock className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{t.title || displayUrl(t.url)}</span>
                <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{displayUrl(t.url)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
