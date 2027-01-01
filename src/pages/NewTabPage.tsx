import { Pencil, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type DragEvent, type ReactNode } from 'react';
import type { FavoriteItem, ShortcutItem, SiteLink } from '../../shared/settings';
import { useBackground } from '../components/newtab/Background';
import { NewsColumns } from '../components/newtab/NewsColumns';
import { ShortcutDialog } from '../components/newtab/ShortcutDialog';
import { openSite, SiteIcon, SiteTile } from '../components/newtab/SiteTile';
import { showSettingsSection } from './settings-section';
import { useLibrary } from '../hooks/useLibrary';
import { usePreference } from '../stores/preferences';

const TOPICS = ['newtab', 'bookmarks', 'history'] as const;
const TIME = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
const DATE = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wait = (): void => {
      timer = setTimeout(() => {
        setNow(new Date());
        wait();
      }, 60_000 - (Date.now() % 60_000));
    };
    wait();
    return () => clearTimeout(timer);
  }, []);
  return (
    <time dateTime={now.toISOString()} className="mt-4 text-center">
      <span className="block text-4xl font-light tabular-nums">{TIME.format(now)}</span>
      <span className="mt-1 block text-sm text-slate-600 first-letter:uppercase dark:text-slate-300">{DATE.format(now)}</span>
    </time>
  );
}

/** Do giao diện vẽ, không nằm trong tab, nên website không thể đọc được lối tắt hay lịch sử ở đây. */
export function NewTabPage() {
  const load = useCallback(() => window.webcrm.newTab.data(), []);
  const data = useLibrary(TOPICS, load);
  const { dark, style } = useBackground();
  const show = {
    clock: usePreference('newTab.clock'), news: usePreference('newTab.news'), shortcuts: usePreference('newTab.shortcuts'),
    favorites: usePreference('newTab.favorites'), recent: usePreference('newTab.recent')
  };
  const [undo, setUndo] = useState<Undo | null>(null);
  const { newTab } = window.webcrm;
  const removeFavorite = async ({ id, title }: FavoriteItem): Promise<void> => {
    const removed = await newTab.removeFavorite(id);
    setUndo({ text: `Đã xóa dấu trang "${title}"`, run: () => newTab.restoreFavorite(removed) });
  };
  const hideRecent = async ({ url, title }: SiteLink): Promise<void> => {
    await newTab.hideRecent(url, true);
    setUndo({ text: `Đã xóa "${title}" khỏi Truy cập gần đây`, run: () => newTab.hideRecent(url, false) });
  };
  return (
    <main data-dark={dark || undefined} style={style} className="relative h-full overflow-y-auto text-slate-800 dark:text-slate-100">
      <div className="flex min-h-full flex-col items-center px-6 pt-6 pb-16">
        <img src="/logo.svg" alt="" className="size-24" draggable={false} />
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">WebCRM</h1>
        {show.clock && <Clock />}
        {show.news && <NewsColumns />}
        {data && show.shortcuts && <Shortcuts items={data.shortcuts} />}
        <div className="mt-6 grid w-full max-w-3xl gap-6 md:grid-cols-2">
          {data && show.favorites && data.favorites.length > 0 && <SiteList title="Yêu thích" sites={data.favorites} removeLabel="Xóa dấu trang" onRemove={removeFavorite} />}
          {data && show.recent && data.recent.length > 0 && <SiteList title="Truy cập gần đây" sites={data.recent} removeLabel="Xóa khỏi danh sách" onRemove={hideRecent} />}
        </div>
      </div>
      <button
        type="button"
        onClick={() => showSettingsSection('newtab')}
        className="glass fixed right-4 bottom-4 flex h-9 items-center gap-2 rounded-full border border-white/60 px-4 text-sm shadow-sm hover:brightness-105 dark:border-white/10"
      >
        <SlidersHorizontal className="size-4" aria-hidden /> Tùy chỉnh
      </button>
      <UndoBar undo={undo} onClose={() => setUndo(null)} />
    </main>
  );
}

function Shortcuts({ items }: { items: ShortcutItem[] }) {
  const [editing, setEditing] = useState<ShortcutItem | 'new' | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const { newTab } = window.webcrm;

  const drop = (event: DragEvent, target: number): void => {
    event.preventDefault();
    if (dragged === null || dragged === target) return;
    const ids = items.map((s) => s.id);
    const to = ids.indexOf(target);
    ids.splice(ids.indexOf(dragged), 1);
    ids.splice(to, 0, dragged);
    void newTab.reorderShortcuts(ids);
  };

  return (
    <section aria-label="Lối tắt" className="mt-8 flex max-w-3xl flex-wrap justify-center gap-2">
      {items.map((s) => (
        <div key={s.id} draggable onDragStart={() => setDragged(s.id)} onDragEnd={() => setDragged(null)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, s.id)} className={dragged === s.id ? 'opacity-40' : ''}>
          <SiteTile site={s}>
            <span className="absolute top-0 right-0 flex rounded-lg bg-white text-slate-700 opacity-0 shadow group-focus-within:opacity-100 group-hover:opacity-100 dark:bg-slate-700 dark:text-slate-100">
              <TileButton label={`Sửa lối tắt ${s.title}`} onClick={() => setEditing(s)}><Pencil className="size-3.5" aria-hidden /></TileButton>
              <TileButton label={`Xóa lối tắt ${s.title}`} onClick={() => void newTab.removeShortcut(s.id)}><Trash2 className="size-3.5" aria-hidden /></TileButton>
            </span>
          </SiteTile>
        </div>
      ))}
      <button type="button" onClick={() => setEditing('new')} className="flex w-24 flex-col items-center gap-2 rounded-xl p-2 hover:bg-slate-500/15">
        <span className="glass grid size-12 place-items-center rounded-full border border-white/60 dark:border-white/10"><Plus className="size-5" aria-hidden /></span>
        <span className="text-xs">Thêm lối tắt</span>
      </button>
      {editing && <ShortcutDialog shortcut={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function TileButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" title={label} aria-label={label} onClick={onClick} className="grid size-6 place-items-center rounded-lg hover:bg-slate-500/20">{children}</button>;
}

interface Undo {
  text: string;
  run: () => Promise<void>;
}

/** Tự ẩn sau 10 giây, trừ khi chuột hoặc bàn phím đang ở trên đó. */
function UndoBar({ undo, onClose }: { undo: Undo | null; onClose: () => void }) {
  const [held, setHeld] = useState(false);
  const close = (): void => {
    setHeld(false);
    onClose();
  };
  useEffect(() => {
    if (!undo || held) return;
    const timer = setTimeout(onClose, 10_000);
    return () => clearTimeout(timer);
  }, [undo, held]);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-4 flex justify-center px-40">
      {undo && (
        <div onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} className="pointer-events-auto flex h-10 min-w-0 items-center gap-2 rounded-full bg-slate-800 pr-1.5 pl-4 text-sm text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">
          <span className="truncate">{undo.text}</span>
          <button type="button" onClick={() => { close(); void undo.run(); }} className="shrink-0 rounded-full px-3 py-1 font-semibold hover:bg-slate-500/40">Hoàn tác</button>
        </div>
      )}
    </div>
  );
}

function SiteList<T extends SiteLink>({ title, sites, removeLabel, onRemove }: { title: string; sites: T[]; removeLabel: string; onRemove: (site: T) => Promise<void> }) {
  return (
    <section aria-label={title} className="glass min-w-0 rounded-2xl border border-white/60 p-3 dark:border-white/10">
      <h2 className="px-2 pb-1 text-sm font-semibold">{title}</h2>
      <ul>
        {sites.map((s, i) => (
          <li key={`${s.url} ${i}`} className="group relative">
            <button type="button" title={s.url} {...openSite(s.url)} className="flex h-9 w-full items-center gap-3 rounded-lg px-2 text-left group-focus-within:pr-10 group-hover:bg-slate-500/15 group-hover:pr-10">
              <SiteIcon icon={s.icon} title={s.title} className="size-5" />
              <span className="truncate text-sm">{s.title}</span>
            </button>
            <button
              type="button"
              title={removeLabel}
              aria-label={`${removeLabel}: ${s.title}`}
              onClick={() => void onRemove(s)}
              className="pointer-events-none absolute top-1 right-1 grid size-7 place-items-center rounded-lg opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 hover:bg-red-600 hover:text-white"
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
