import { Clock, Eraser, EyeOff, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { HistoryItem, HistoryRange } from '../../../shared/library';
import { useBrowserStore } from '../../stores/browser-store';
import { useLibrary } from '../../hooks/useLibrary';
import { formatDay, HISTORY_RANGE_LABELS, formatTime } from '../../utils/format';
import { SiteIcon } from '../newtab/SiteTile';
import { EmptyState, FIELD, RowButton, SearchField, SECONDARY } from '../sidebar/PanelParts';

const PAGE = 100;
const MAX = 1000;

export function HistoryPanel() {
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  return isPrivate ? <EmptyState icon={EyeOff} text="Cửa sổ riêng tư không ghi lịch sử. Hãy mở cửa sổ thường để xem lịch sử của hồ sơ." /> : <HistoryList />;
}

function HistoryList() {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [range, setRange] = useState<HistoryRange>('hour');
  const { history, navigate } = window.webcrm;
  const load = useCallback(() => window.webcrm.history.list({ text: query, limit }), [query, limit]);
  const items = useLibrary('history', load);
  useEffect(() => setLimit(PAGE), [query]);

  if (!items) return null;
  const days = Map.groupBy(items, (i) => new Date(i.visitedAt).toDateString());

  const row = (item: HistoryItem) => (
    <li key={item.id} className="group flex h-11 items-center gap-2 rounded-lg px-2 hover:bg-slate-500/10">
      <button
        type="button"
        title={`${item.title}\n${item.url}`}
        className="flex h-full min-w-0 flex-1 items-center gap-3 text-left"
        onClick={(e) => void navigate(item.url, e.ctrlKey || e.metaKey)}
        onAuxClick={(e) => {
          if (e.button === 1) void navigate(item.url, true);
        }}
      >
        <time dateTime={new Date(item.visitedAt).toISOString()} className="shrink-0 text-xs text-slate-600 tabular-nums dark:text-slate-400">{formatTime(item.visitedAt)}</time>
        <SiteIcon icon={item.icon} title={item.host} className="size-4" />
        <span className="min-w-0">
          <span className="block truncate text-sm">{item.title}</span>
          <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{item.host}</span>
        </span>
      </button>
      <span className="hidden shrink-0 group-focus-within:flex group-hover:flex">
        <RowButton icon={Eraser} label={`Xóa mọi trang của ${item.host}`} onClick={() => void history.removeSite(item.host)} />
        <RowButton icon={Trash2} label="Xóa mục này" onClick={() => void history.remove(item.id)} />
      </span>
    </li>
  );

  return (
    <>
      <div className="space-y-2 p-2">
        <SearchField label="Tìm trong lịch sử" value={query} onChange={setQuery} />
        <div className="flex gap-1">
          <select aria-label="Khoảng thời gian cần xóa" className={`${FIELD} flex-1`} value={range} onChange={(e) => setRange(e.target.value as HistoryRange)}>
            {HISTORY_RANGE_LABELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <button type="button" className={`${SECONDARY} text-red-700 dark:text-red-400`} onClick={() => void history.clear(range)}>Xóa lịch sử</button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-4">
        {items.length === 0 && (
          <EmptyState icon={Clock} text={query.trim() ? `Không có trang nào khớp với "${query.trim()}".` : 'Các trang bạn mở sẽ hiện ở đây.'} />
        )}
        {[...days].map(([day, entries]) => (
          <section key={day}>
            <h3 className="sticky top-0 bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-600 dark:bg-slate-900 dark:text-slate-300">{formatDay(entries[0]!.visitedAt)}</h3>
            <ul>{entries.map(row)}</ul>
          </section>
        ))}
        {items.length === limit && limit < MAX && (
          <button type="button" className={`${SECONDARY} mt-2 w-full`} onClick={() => setLimit((n) => Math.min(MAX, n + PAGE * 2))}>Xem thêm</button>
        )}
        {items.length >= MAX && <p className="px-2 py-3 text-xs text-slate-600 dark:text-slate-400">Đang hiện 1.000 mục gần nhất. Dùng ô tìm kiếm để tới các mục cũ hơn.</p>}
      </div>
    </>
  );
}
