import { Church, Globe, HeartPulse, Newspaper, RefreshCw, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { NewsColumn, NewsColumnId, NewsItem } from '../../../shared/news';
import { openSite } from './SiteTile';

const COLUMNS: readonly [NewsColumnId, string, LucideIcon][] = [
  ['church', 'Giáo hội', Church], ['vietnam', 'Việt Nam', Newspaper], ['world', 'Quốc tế', Globe], ['health', 'Sức khỏe', HeartPulse]
];
const REFRESH_MS = 15 * 60_000;
const SHORT = 6;
const DAY = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
const FULL = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeStyle: 'short' });

function ago(time: number): string {
  const minutes = Math.floor((Date.now() - time) / 60_000);
  if (minutes < 1) return 'Vừa xong';
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} giờ trước`;
  return minutes < 7 * 24 * 60 ? `${Math.floor(minutes / (24 * 60))} ngày trước` : DAY.format(time);
}

/** Tiêu đề tin chỉ được đưa vào dưới dạng chữ, không bao giờ dưới dạng HTML. */
export function NewsColumns() {
  const [columns, setColumns] = useState<NewsColumn[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async (fresh: boolean): Promise<void> => {
    setLoading(true);
    try {
      setColumns(await window.webcrm.news.list(fresh));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load(false);
    const timer = setInterval(() => void load(false), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <section aria-label="Tin mới" aria-busy={loading} className="mt-8 w-full max-w-7xl">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold">Tin mới</h2>
        <button type="button" disabled={loading} onClick={() => void load(true)} className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-sm hover:bg-slate-500/15 disabled:opacity-60">
          <RefreshCw className={`size-4 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden /> {loading ? 'Đang lấy tin' : 'Làm mới'}
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {COLUMNS.map(([id, title, Icon]) => (
          <Column key={id} title={title} Icon={Icon} column={columns?.find((c) => c.id === id) ?? null} loading={loading} limit={expanded ? Infinity : SHORT} />
        ))}
      </div>
      {columns?.some((c) => c.items.length > SHORT) && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="mx-auto mt-2 block rounded-lg px-3 py-1.5 text-sm hover:bg-slate-500/15">
          {expanded ? 'Thu gọn' : 'Xem thêm tin'}
        </button>
      )}
    </section>
  );
}

function Column({ title, Icon, column, loading, limit }: { title: string; Icon: LucideIcon; column: NewsColumn | null; loading: boolean; limit: number }) {
  const items = column?.items ?? [];
  return (
    <section aria-label={`Tin ${title}`} className="glass min-w-0 rounded-2xl border border-white/60 p-3 dark:border-white/10">
      <h3 className="flex items-center gap-2 px-2 pb-1 text-sm font-semibold">
        <Icon className="size-4 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden /> {title}
      </h3>
      {items.length === 0 ? (
        <p className="px-2 py-3 text-sm text-slate-600 dark:text-slate-300">{loading ? 'Đang lấy tin…' : 'Chưa lấy được tin. Kiểm tra kết nối mạng rồi bấm Làm mới.'}</p>
      ) : (
        <ul>
          {items.slice(0, limit).map((item, i) => (
            <li key={item.url}>
              <button type="button" title={`${item.title}\n${FULL.format(item.publishedAt)}`} {...openSite(item.url)} className={`w-full rounded-lg px-2 py-1.5 text-left hover:bg-slate-500/15 ${i === 0 ? 'block' : 'flex items-start gap-3'}`}>
                <Picture key={item.image} item={item} Icon={Icon} className={i === 0 ? 'mb-2 aspect-video w-full' : 'mt-0.5 h-14 w-20'} />
                <span className="block min-w-0">
                  <span className={`line-clamp-3 leading-snug ${i === 0 ? 'text-base font-medium' : 'text-sm'}`}>{item.title}</span>
                  <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-300">{item.source} · {ago(item.publishedAt)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && column!.failed.length > 0 && (
        <p className="px-2 pt-1 text-xs text-slate-600 dark:text-slate-300">Chưa cập nhật được: {column!.failed.join(', ')}</p>
      )}
    </section>
  );
}

/** Tin không có hình, hoặc hình không tải được, thì hiện biểu tượng của cột để các dòng vẫn thẳng hàng. */
function Picture({ item, Icon, className }: { item: NewsItem; Icon: LucideIcon; className: string }) {
  const [missing, setMissing] = useState(false);
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-500/15 ${className}`}>
      {missing
        ? <Icon className="size-5 text-slate-500 dark:text-slate-400" aria-hidden />
        : <img src={item.image} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setMissing(true)} className="size-full object-cover" />}
    </span>
  );
}
