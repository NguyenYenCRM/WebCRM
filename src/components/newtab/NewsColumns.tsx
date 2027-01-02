import { Church, Cpu, ExternalLink, Globe, GraduationCap, HeartPulse, Newspaper, Play, RefreshCw, TrendingUp, Trophy, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { isVideoPage, VIDEO_PLAYER, type NewsColumn, type NewsColumnId, type NewsItem } from '../../../shared/news';
import { Dialog } from '../browser/Dialog';
import { openSite } from './SiteTile';

const COLUMNS: readonly [NewsColumnId, string, LucideIcon][] = [
  ['church', 'Giáo hội', Church], ['vietnam', 'Việt Nam', Newspaper], ['world', 'Quốc tế', Globe], ['health', 'Sức khỏe', HeartPulse],
  ['economy', 'Kinh tế', TrendingUp], ['tech', 'Công nghệ', Cpu], ['education', 'Giáo dục', GraduationCap], ['sport', 'Thể thao', Trophy]
];
const REFRESH_MS = 2 * 60_000;
/** Chuột hay phím vừa động trong mức này thì chưa đổi danh sách, để người đọc không bấm nhầm tin vừa chen vào. */
const BUSY_MS = 4_000;
const SHORT = 6;
const TIME = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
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
  const [watching, setWatching] = useState<NewsItem | null>(null);

  const [updated, setUpdated] = useState<number | null>(null);
  const lastTouch = useRef(0);
  const touch = (): void => { lastTouch.current = Date.now(); };

  const show = useCallback((next: NewsColumn[]): void => {
    setColumns(next);
    setUpdated(Date.now());
    setLoading(false);
  }, []);
  const reload = async (): Promise<void> => {
    setLoading(true);
    try {
      show(await window.webcrm.news.list(true));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    const { news } = window.webcrm;
    let gone = false;
    let waiting = 0;
    /** Đổi danh sách khi người đọc ngừng tay. Lần làm mới sau tới trước thì thay cho lần đang chờ. */
    const calmly = (next: NewsColumn[]): void => {
      clearTimeout(waiting);
      const left = lastTouch.current + BUSY_MS - Date.now();
      if (gone) return;
      if (left > 0) waiting = window.setTimeout(() => calmly(next), left);
      else show(next);
    };
    const refresh = async (): Promise<void> => {
      if (!document.hidden) calmly(await news.list(false));
    };
    // Tin đang giữ hiện ngay, rồi mới hỏi các nguồn.
    void news.kept().then((kept) => { if (kept && !gone) setColumns((now) => now ?? kept); });
    void news.list(false).then((next) => { if (!gone) show(next); }, () => { if (!gone) setLoading(false); });
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => {
      gone = true;
      clearInterval(timer);
      clearTimeout(waiting);
    };
  }, [show]);

  return (
    <section aria-label="Tin mới" aria-busy={loading} onPointerMove={touch} onPointerDown={touch} onWheel={touch} onKeyDown={touch} className="mt-8 w-full max-w-7xl">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold">
          Tin mới{updated && <span className="ml-2 font-normal text-slate-600 dark:text-slate-300">Cập nhật lúc {TIME.format(updated)}, tự làm mới mỗi 2 phút</span>}
        </h2>
        <button type="button" disabled={loading} onClick={() => void reload()} className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-sm hover:bg-slate-500/15 disabled:opacity-60">
          <RefreshCw className={`size-4 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden /> {loading ? 'Đang lấy tin' : 'Làm mới'}
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {COLUMNS.map(([id, title, Icon]) => (
          <Column key={id} title={title} Icon={Icon} column={columns?.find((c) => c.id === id) ?? null} loading={loading} limit={expanded ? Infinity : SHORT} onWatch={setWatching} />
        ))}
      </div>
      {columns?.some((c) => c.items.length > SHORT) && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="mx-auto mt-2 block rounded-lg px-3 py-1.5 text-sm hover:bg-slate-500/15">
          {expanded ? 'Thu gọn' : 'Xem thêm tin'}
        </button>
      )}
      {watching && <Player item={watching} onClose={() => setWatching(null)} />}
    </section>
  );
}

function Column({ title, Icon, column, loading, limit, onWatch }: { title: string; Icon: LucideIcon; column: NewsColumn | null; loading: boolean; limit: number; onWatch: (item: NewsItem) => void }) {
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
              <button type="button" title={`${item.title}\n${FULL.format(item.publishedAt)}`} {...openItem(item, onWatch)} className={`w-full rounded-lg px-2 py-1.5 text-left hover:bg-slate-500/15 ${i === 0 ? 'block' : 'flex items-start gap-3'}`}>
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

/** Tin có video thì bấm là xem ngay; bấm chuột giữa hay kèm Ctrl vẫn mở trang trong tab mới như các tin khác. */
function openItem(item: NewsItem, onWatch: (item: NewsItem) => void) {
  const open = openSite(item.url);
  return item.video ? { ...open, onClick: (e: MouseEvent) => (e.ctrlKey || e.metaKey ? open.onClick(e) : onWatch(item)) } : open;
}

/** YouTube chỉ được gọi khi người dùng bấm xem. Không có gì được vẽ đè lên trình phát, theo quy định của YouTube. */
function Player({ item, onClose }: { item: NewsItem; onClose: () => void }) {
  return (
    <Dialog wide title={item.title} onClose={onClose}>
      <iframe src={`${VIDEO_PLAYER}${item.video}?autoplay=1&hl=vi&playsinline=1&rel=0&fs=0`} title={item.title} allow="autoplay; encrypted-media" sandbox="allow-scripts allow-same-origin allow-popups allow-presentation" referrerPolicy="strict-origin-when-cross-origin" className="mt-3 aspect-video w-full rounded-lg bg-black" />
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-sm text-slate-600 dark:text-slate-300">{item.source} · {ago(item.publishedAt)}</span>
        <button type="button" onClick={() => { onClose(); void window.webcrm.navigate(item.url, true); }} className="flex h-9 items-center gap-2 rounded-lg px-3 text-sm hover:bg-slate-500/15">
          <ExternalLink className="size-4" aria-hidden /> {isVideoPage(item.url) ? 'Mở trên YouTube' : 'Đọc bài'}
        </button>
      </div>
    </Dialog>
  );
}

/** Tin không có hình, hoặc hình không tải được, thì hiện biểu tượng của cột để các dòng vẫn thẳng hàng. */
function Picture({ item, Icon, className }: { item: NewsItem; Icon: LucideIcon; className: string }) {
  const [missing, setMissing] = useState(false);
  return (
    <span className={`relative grid shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-500/15 ${className}`}>
      {missing
        ? <Icon className="size-5 text-slate-500 dark:text-slate-400" aria-hidden />
        : <img src={item.image} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setMissing(true)} className="absolute inset-0 size-full object-cover" />}
      {item.video && <span role="img" aria-label="Có video" className="absolute inset-0 grid place-items-center"><span className="grid size-8 place-items-center rounded-full bg-slate-900/70 text-white"><Play className="size-4 fill-current" aria-hidden /></span></span>}
    </span>
  );
}
