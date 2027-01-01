import type { ReactNode } from 'react';
import type { TabState } from '../../../shared/types';
import { useBrowserStore } from '../../stores/browser-store';

/** Hai nửa màn hình. Trang web nằm đè lên từng nửa, chừa vạch 3 px phía trên và khe 4 px ở giữa (xem SPLIT_* trong browser-window.ts). */
export function SplitView({ split, children }: { split: { left: string; right: string }; children: ReactNode }) {
  const { tabs, activeTabId } = useBrowserStore();
  const half = (id: string) => {
    const tab = tabs.find((t) => t.id === id);
    const active = id === activeTabId;
    return (
      <section key={id} aria-label={id === split.left ? 'Nửa bên trái' : 'Nửa bên phải'} className="flex h-full min-w-0 flex-1 flex-col">
        <div className={`h-[3px] shrink-0 ${active ? 'bg-blue-600 dark:bg-blue-400' : 'bg-transparent'}`} />
        <div className="min-h-0 flex-1">{active ? children : tab && <Waiting tab={tab} />}</div>
      </section>
    );
  };
  return <div className="chrome-surface flex h-full gap-1">{half(split.left)}{half(split.right)}</div>;
}

/** Nửa không dùng mà không có trang web để hiện, ví dụ trang tab mới. */
function Waiting({ tab }: { tab: TabState }) {
  if (!tab.page && !tab.error && !tab.reader) return null;
  return (
    <button type="button" onClick={() => void window.webcrm.tabCommand('activate', tab.id)} className="grid size-full place-items-center bg-slate-50 p-6 text-sm text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
      <span className="text-center"><strong className="block font-semibold break-words">{tab.title}</strong>Bấm để dùng nửa này</span>
    </button>
  );
}
