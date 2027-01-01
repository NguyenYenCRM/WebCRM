import { Church, Earth, HeartPulse, MapPin, Pencil, Play, Plus, RefreshCw, Search, VenetianMask, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FeedItem } from '../../../electron/main/news-parser';
import type { NewsColumnId } from '../../../shared/news';
import { hostOf, topSites } from './model';
import { cachedNews, findImage, listNews, type MobileColumn } from './news';
import { SiteIcon } from './SiteIcon';
import { openHere, useStore } from './store';

const DATE = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const TIME = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
const focusAddress = (): void => document.querySelector<HTMLInputElement>('.address input')?.focus();

export function Home({ isPrivate }: { isPrivate: boolean }) {
  if (isPrivate) {
    return (
      <div className="home">
        <VenetianMask size={56} aria-hidden />
        <h1>Tab riêng tư</h1>
        <p className="muted">WebCRM không ghi lịch sử của các tab này. Cookie và dữ liệu website bị xóa khi bạn đóng tab riêng tư cuối cùng.</p>
        <p className="muted">File bạn tải về và dấu trang bạn lưu vẫn còn. Nhà mạng và website vẫn có thể biết bạn truy cập.</p>
      </div>
    );
  }
  return (
    <div className="home">
      <Clock />
      <img className="logo" src="./logo.svg" alt="" />
      <h1>WebCRM</h1>
      <button type="button" className="big-search" onClick={focusAddress}><Search size={19} aria-hidden /> Tìm kiếm hoặc nhập địa chỉ</button>
      <Sites />
      <Marks />
      <News />
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return <p className="clock"><b>{TIME.format(now)}</b> <span>{DATE.format(now)}</span></p>;
}

function Sites() {
  const { shortcuts, history } = useStore();
  const [editing, setEditing] = useState(false);
  const recent = topSites(history, new Set(shortcuts.map((s) => hostOf(s.url))), Math.max(0, 8 - shortcuts.length));
  const edit = (item: (typeof shortcuts)[number] | null): void => useStore.setState({ panel: 'edit-shortcut', editing: item });
  return (
    <section className="block" aria-label="Lối tắt">
      <div className="block-head"><h2>Lối tắt</h2>{shortcuts.length > 0 && <button type="button" className="text-button" onClick={() => setEditing(!editing)}>{editing ? 'Xong' : 'Sửa'}</button>}</div>
      <div className="tiles">
        {shortcuts.map((s) => (
          <button key={s.id} type="button" className="tile" aria-label={editing ? `Sửa lối tắt ${s.title}` : s.title} onClick={() => (editing ? edit(s) : openHere(s.url))}>
            <SiteIcon url={s.url} />{editing && <Pencil size={14} className="tile-pencil" aria-hidden />}<span>{s.title}</span>
          </button>
        ))}
        {!editing && recent.map((s) => <button key={s.url} type="button" className="tile" onClick={() => openHere(s.url)}><SiteIcon url={s.url} /><span>{s.title}</span></button>)}
        <button type="button" className="tile" onClick={() => edit(null)}><span className="site-icon"><Plus size={22} aria-hidden /></span><span>Thêm</span></button>
      </div>
    </section>
  );
}

/** Thanh dấu trang, giống bản máy tính: mục nằm ngoài thư mục đứng trước. */
function Marks() {
  const { bookmarks } = useStore();
  if (bookmarks.length === 0) return null;
  const first = [...bookmarks.filter((b) => !b.folder), ...bookmarks.filter((b) => b.folder)].slice(0, 8);
  return (
    <section className="block" aria-label="Dấu trang">
      <div className="block-head"><h2>Dấu trang</h2><button type="button" className="text-button" onClick={() => useStore.setState({ panel: 'bookmarks' })}>Tất cả ({bookmarks.length})</button></div>
      <div className="tiles">{first.map((b) => <button key={b.id} type="button" className="tile" onClick={() => openHere(b.url)}><SiteIcon url={b.url} /><span>{b.title}</span></button>)}</div>
    </section>
  );
}

const ICONS: Record<NewsColumnId, LucideIcon> = { church: Church, vietnam: MapPin, world: Earth, health: HeartPulse };
const TITLES: readonly [NewsColumnId, string][] = [['church', 'Giáo hội'], ['vietnam', 'Việt Nam'], ['world', 'Quốc tế'], ['health', 'Sức khỏe']];
const SHORT = 5;
const RETRY_AFTER = [5_000, 15_000, 45_000];

function News() {
  const enabled = useStore((s) => s.settings.news);
  const [columns, setColumns] = useState<MobileColumn[] | null>(cachedNews);
  const [loading, setLoading] = useState(false);
  const [limit, setLimit] = useState(SHORT);
  const load = useCallback(async (fresh: boolean) => {
    setLoading(true);
    const result = await listNews(fresh, setColumns);
    setColumns(result);
    setLoading(false);
    return result.every((c) => c.items.length > 0);
  }, []);
  // Mở ứng dụng khi mạng chưa sẵn sàng: cột nào còn trống thì tự lấy lại vài lần, và lấy ngay khi có mạng.
  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    let gone = false;
    let tries = 0;
    let full = false;
    const run = async (fresh: boolean): Promise<void> => {
      clearTimeout(timer);
      full = await load(fresh);
      const wait = RETRY_AFTER[tries++];
      if (!full && !gone && wait) timer = window.setTimeout(() => void run(true), wait);
    };
    const online = (): void => { if (!full) { tries = 0; void run(true); } };
    void run(false);
    window.addEventListener('online', online);
    return () => { gone = true; clearTimeout(timer); window.removeEventListener('online', online); };
  }, [enabled, load]);
  if (!enabled) return null;
  return (
    <section className="block" aria-label="Tin mới" aria-busy={loading}>
      <div className="block-head">
        <h2>Tin mới</h2>
        <button type="button" className="text-button" disabled={loading} onClick={() => void load(true)}><RefreshCw size={15} className={loading ? 'spin' : ''} aria-hidden /> {loading ? 'Đang lấy tin' : 'Làm mới'}</button>
      </div>
      <div className="columns">
        {TITLES.map(([id, title]) => {
          const column = columns?.find((c) => c.id === id);
          const Icon = ICONS[id];
          return (
            <section key={id} className="card" aria-label={`Tin ${title}`}>
              <h3><Icon size={17} aria-hidden /> {title}</h3>
              {!column?.items.length && <p className="muted">{loading || !columns ? 'Đang lấy tin…' : 'Chưa lấy được tin. Kiểm tra mạng rồi bấm Làm mới.'}</p>}
              {column?.items.slice(0, limit).map((item, i) => <Article key={item.url} item={item} Icon={Icon} big={i === 0} />)}
              {!!column?.items.length && column.failed.length > 0 && <p className="muted">Chưa cập nhật được: {column.failed.join(', ')}</p>}
            </section>
          );
        })}
      </div>
      {columns?.some((c) => c.items.length > SHORT) && <button type="button" className="text-button center" onClick={() => setLimit(limit === SHORT ? 20 : SHORT)}>{limit === SHORT ? 'Xem thêm tin' : 'Thu gọn'}</button>}
    </section>
  );
}

function Article({ item, Icon, big }: { item: FeedItem; Icon: LucideIcon; big: boolean }) {
  const [image, setImage] = useState(item.image);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (item.image) return;
    let gone = false;
    void findImage(item.url).then((found) => { if (!gone) found ? setImage(found) : setMissing(true); });
    return () => { gone = true; };
  }, [item]);
  return (
    <button type="button" className={`article ${big ? 'big' : ''}`} onClick={() => openHere(item.url)}>
      <span className="picture">{image && !missing ? <img src={image} alt="" loading="lazy" decoding="async" onError={() => setMissing(true)} /> : <Icon size={20} aria-hidden />}{item.video && <i className="play" role="img" aria-label="Có video"><Play size={15} aria-hidden /></i>}</span>
      <span className="article-text"><b>{item.title}</b><small>{item.source} · {ago(item.publishedAt)}</small></span>
    </button>
  );
}

function ago(time: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60_000));
  if (minutes < 1) return 'vừa xong';
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} giờ trước`;
  return `${Math.round(minutes / 1440)} ngày trước`;
}
