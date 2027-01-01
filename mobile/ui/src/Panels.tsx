import {
  ArrowLeft, Bookmark as BookmarkIcon, Clock, Download, FileDown, FileUp, Folder, Minus, Monitor, Pencil, Plus, Printer, RotateCcw, Search, Settings as Cog, Share2, Trash2, VenetianMask, UserRound, Sparkles, Languages, Megaphone, X, Plus as PlusIcon, TextSearch
} from 'lucide-react';
import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from 'react';
import { resolveInput } from '../../../shared/address';
import { isRoot } from '../../../shared/sync/merge';
import { adsBlockedOn } from './ads';
import { IconButton } from './Bars';
import { addBookmark, exportBookmarks, foldersOf, importBookmarks, OTHER, removeNode, updateBookmark } from './library';
import { dayTitle, formatSize, hostOf, isWeb, newId, search, ZOOMS, type Tab } from './model';
import { send } from './native';
import { changeBookmarks, changeSettings, closeAll, closeTab, notify, openHere, openTab, pageOf, toggleAds, reopenTab, selectTab, setDesktop, useStore, type Panel } from './store';
import { SiteIcon } from './SiteIcon';

export const show = (panel: Panel): void => useStore.setState({ panel, editing: null });

export function Screen({ title, back = null, actions, children }: { title: string; back?: Panel; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="screen" role="dialog" aria-label={title}>
      <header><IconButton label="Đóng" onClick={() => show(back)}><ArrowLeft /></IconButton><h1>{title}</h1>{actions}</header>
      <div className="screen-body">{children}</div>
    </section>
  );
}

/* ---- Menu ---- */
export function Menu({ tab }: { tab: Tab }) {
  const { settings, privateTabs, closed, platform, account } = useStore();
  const ads = adsBlockedOn(tab.url, settings);
  const web = isWeb(tab.url);
  const live = web && tab.live && !tab.error;
  const close = (action: () => void) => () => { show(null); action(); };
  const step = (by: number): void => {
    const next = ZOOMS[ZOOMS.indexOf(settings.zoom) + by];
    if (next) changeSettings({ zoom: next });
  };
  return (
    <aside className="menu" aria-label="Menu">
      <div className="menu-grid">
        <Item icon={<PlusIcon />} label="Tab mới" onClick={() => openTab('', { private: false })} />
        <Item icon={<VenetianMask />} label="Tab riêng tư" disabled={!privateTabs} onClick={() => openTab('', { private: true })} />
        <Item icon={<BookmarkIcon />} label="Dấu trang" onClick={() => show('bookmarks')} />
        <Item icon={<Clock />} label="Lịch sử" onClick={() => show('history')} />
        <Item icon={<Download />} label="Tải xuống" onClick={() => show('downloads')} />
        <Item icon={<RotateCcw />} label="Mở lại tab" disabled={closed.length === 0} onClick={() => reopenTab()} />
        <Item icon={<Share2 />} label="Chia sẻ" disabled={!web} onClick={close(() => send('share', { url: tab.url, title: tab.title }))} />
        <Item icon={<TextSearch />} label="Tìm trong trang" disabled={!web || !tab.live} onClick={close(() => {
          if (platform === 'ios') send('find', { id: tab.id, text: '' });
          else useStore.setState({ find: { index: 0, count: 0 } });
        })} />
        <Item icon={<Sparkles />} label="Trợ lý AI" onClick={() => show('ai')} />
        <Item icon={<Languages />} label="Dịch trang" disabled={!live} onClick={close(() => void pageOf(tab.id)?.translation.open())} />
        {settings.blockAds && web && <Item icon={<Megaphone />} label={ads ? 'Đang chặn quảng cáo' : 'Chặn quảng cáo'} pressed={ads} disabled={!live} onClick={close(toggleAds)} />}
        <Item icon={<Printer />} label="In, lưu PDF" disabled={!web || !tab.live} onClick={close(() => send('print', { id: tab.id }))} />
        <Item icon={<Monitor />} label="Bản máy tính" pressed={tab.desktop} disabled={!web} onClick={close(() => setDesktop(!tab.desktop))} />
        <Item icon={<Cog />} label="Cài đặt" onClick={() => show('settings')} />
        <Item icon={<UserRound />} label={account.email ? 'Tài khoản' : 'Đăng nhập'} onClick={() => show('account')} />
        <Item icon={<X />} label="Đóng menu" onClick={() => show(null)} />
      </div>
      <div className="menu-zoom">
        <span>Cỡ chữ trang web</span>
        <IconButton label="Nhỏ hơn" disabled={settings.zoom === ZOOMS[0]} onClick={() => step(-1)}><Minus /></IconButton>
        <button type="button" className="text-button" aria-label="Về 100%" onClick={() => changeSettings({ zoom: 100 })}>{settings.zoom}%</button>
        <IconButton label="Lớn hơn" disabled={settings.zoom === ZOOMS.at(-1)} onClick={() => step(1)}><Plus /></IconButton>
      </div>
    </aside>
  );
}
const Item = ({ icon, label, pressed, ...props }: { icon: ReactNode; label: string; pressed?: boolean; disabled?: boolean; onClick(): void }) => (
  <button type="button" className={`menu-item ${pressed ? 'on' : ''}`} aria-pressed={pressed} {...props}>{icon}<span>{label}</span></button>
);

/* ---- Danh sách tab ---- */
export function Tabs() {
  const { tabs, active, privateTabs, closed } = useStore();
  const [isPrivate, setPrivate] = useState(() => tabs.find((t) => t.id === active)?.private ?? false);
  const shown = tabs.filter((t) => t.private === isPrivate);
  return (
    <Screen title="Tab đang mở" actions={<IconButton label="Tab mới" onClick={() => openTab('', { private: isPrivate })}><Plus /></IconButton>}>
      {privateTabs && (
        <div className="segments" role="group" aria-label="Loại tab">
          <button type="button" aria-pressed={!isPrivate} onClick={() => setPrivate(false)}>Thường ({tabs.filter((t) => !t.private).length})</button>
          <button type="button" aria-pressed={isPrivate} onClick={() => setPrivate(true)}>Riêng tư ({tabs.filter((t) => t.private).length})</button>
        </div>
      )}
      {shown.length === 0 && <Empty>{isPrivate ? 'Chưa có tab riêng tư nào.' : 'Chưa có tab nào.'}</Empty>}
      {shown.map((t) => (
        <Row key={t.id} on={t.id === active} icon={t.private ? <VenetianMask size={20} aria-hidden /> : <SiteIcon url={t.url} />} title={t.title || (t.url ? hostOf(t.url) : 'Tab mới')} detail={t.url ? hostOf(t.url) : 'Trang chủ WebCRM'}
          onClick={() => selectTab(t.id)} actions={<IconButton label={`Đóng tab ${t.title || 'mới'}`} onClick={() => closeTab(t.id)}><X /></IconButton>} />
      ))}
      {shown.length > 1 && <button type="button" className="text-button center danger" onClick={() => closeAll(isPrivate)}>Đóng {shown.length} tab</button>}
      {!isPrivate && closed.length > 0 && (
        <>
          <h2 className="group">Vừa đóng</h2>
          {closed.slice(0, 8).map((t) => <Row key={t.id} icon={<RotateCcw size={18} aria-hidden />} title={t.title || hostOf(t.url)} detail={hostOf(t.url)} onClick={() => reopenTab(t)} />)}
        </>
      )}
    </Screen>
  );
}

function Row({ icon, title, detail, on, onClick, actions }: { icon: ReactNode; title: string; detail?: string; on?: boolean; onClick(): void; actions?: ReactNode }) {
  return (
    <div className={`list-row ${on ? 'on' : ''}`}>
      <button type="button" className="row" aria-current={on || undefined} onClick={onClick}>{icon}<span className="row-text"><b>{title}</b>{detail && <small>{detail}</small>}</span></button>
      {actions}
    </div>
  );
}
const Empty = ({ children }: { children: ReactNode }) => <p className="empty muted">{children}</p>;
const SearchBox = ({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) => (
  <label className="search-box"><Search size={17} aria-hidden /><input type="search" aria-label={label} placeholder={label} value={value} autoCapitalize="none" autoCorrect="off" onChange={(e) => onChange(e.target.value)} /></label>
);

/* ---- Dấu trang ---- */
export function Bookmarks() {
  const { bookmarks, library, account } = useStore();
  const [query, setQuery] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const found = search(bookmarks, query);
  const byFolder = Map.groupBy(found, (b) => b.folder);
  // Thư mục trống vẫn hiện để xóa được, trừ khi đang tìm.
  const groups = foldersOf(library.nodes).map(({ id, path }) => ({ id, path, items: byFolder.get(path) ?? [] }))
    .filter(({ id, items }) => items.length > 0 || !query && !isRoot(id) && !library.nodes.some((n) => n.parent === id));
  const read = async (chosen: File | undefined): Promise<void> => {
    if (!chosen) return;
    try {
      const html = await chosen.text();
      const before = useStore.getState().bookmarks.length;
      changeBookmarks((nodes) => importBookmarks(html, nodes));
      notify(`Đã nhập ${useStore.getState().bookmarks.length - before} dấu trang.`);
    } catch {
      notify('File này không phải file dấu trang HTML.');
    }
  };
  return (
    <Screen title="Dấu trang">
      <SearchBox label="Tìm dấu trang" value={query} onChange={setQuery} />
      {found.length === 0 && <Empty>{query ? 'Không tìm thấy dấu trang nào.' : 'Chưa có dấu trang. Mở một trang rồi bấm ngôi sao, hoặc đăng nhập để lấy dấu trang từ máy tính.'}</Empty>}
      {!account.email && !query && <button type="button" className="text-button center" onClick={() => show('account')}><UserRound size={17} aria-hidden /> Đăng nhập để đồng bộ với máy tính</button>}
      {groups.map(({ id, path, items }) => (
        <section key={id}>
          {(path || groups.length > 1) && (
            <h2 className="group"><Folder size={15} aria-hidden /> <span className="grow">{path || 'Thanh dấu trang'}</span>
              {items.length === 0 && <IconButton label={`Xóa thư mục trống ${path}`} small onClick={() => changeBookmarks((nodes) => removeNode(nodes, id))}><Trash2 /></IconButton>}
            </h2>
          )}
          {items.map((b) => (
            <Row key={b.id} icon={<SiteIcon url={b.url} />} title={b.title} detail={hostOf(b.url)} onClick={() => openHere(b.url)}
              actions={<IconButton label={`Sửa ${b.title}`} onClick={() => useStore.setState({ panel: 'edit-bookmark', editing: b })}><Pencil /></IconButton>} />
          ))}
        </section>
      ))}
      <div className="buttons">
        <button type="button" onClick={() => file.current?.click()}><FileUp size={17} aria-hidden /> Nhập từ file</button>
        <button type="button" disabled={bookmarks.length === 0} onClick={() => send('exportFile', { name: 'dau-trang-webcrm.html', text: exportBookmarks(library.nodes) })}><FileDown size={17} aria-hidden /> Xuất ra file</button>
      </div>
      <input ref={file} type="file" accept=".html,.htm,text/html" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
    </Screen>
  );
}

function LinkForm({ title, back, initial, folders, onSave, onDelete }: {
  title: string; back: Panel; initial: { title: string; url: string; folder?: string } | null; folders?: string[];
  onSave(value: { title: string; url: string; folder: string }): void; onDelete?: () => void;
}) {
  const [name, setName] = useState(initial?.title ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [folder, setFolder] = useState(initial?.folder ?? '');
  const [error, setError] = useState('');
  const submit = (): void => {
    const resolved = resolveInput(url);
    if (resolved?.kind !== 'url' || !isWeb(resolved.url)) return setError('Địa chỉ chưa đúng. Ví dụ: vatican.va');
    onSave({ title: name.trim() || hostOf(resolved.url), url: resolved.url, folder: folder.trim() });
    show(back);
  };
  return (
    <Screen title={title} back={back}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label>Tên<input value={name} maxLength={300} onChange={(e) => setName(e.target.value)} /></label>
        <label>Địa chỉ<input value={url} inputMode="url" autoCapitalize="none" autoCorrect="off" onChange={(e) => { setUrl(e.target.value); setError(''); }} /></label>
        {folders && <label>Thư mục (để trống nếu không cần)<input value={folder} list="folders" maxLength={200} onChange={(e) => setFolder(e.target.value)} /><datalist id="folders">{folders.map((f) => <option key={f} value={f} />)}</datalist></label>}
        {error && <p className="danger" role="alert">{error}</p>}
        <button type="submit" className="primary">Lưu</button>
        {onDelete && <button type="button" className="danger" onClick={() => { onDelete(); show(back); }}><Trash2 size={17} aria-hidden /> Xóa</button>}
      </form>
    </Screen>
  );
}

export function EditBookmark() {
  const { editing, bookmarks, library } = useStore();
  const item = bookmarks.find((b) => b.id === editing?.id);
  return <LinkForm title="Sửa dấu trang" back="bookmarks" initial={item ?? null} folders={foldersOf(library.nodes).map((f) => f.path).filter((path) => path && path !== OTHER)}
    onSave={(v) => changeBookmarks((nodes) => (item ? updateBookmark(nodes, item.id, v) : addBookmark(nodes, v)))}
    onDelete={() => changeBookmarks((nodes) => (item ? removeNode(nodes, item.id) : nodes))} />;
}

export function EditShortcut() {
  const { editing, shortcuts } = useStore();
  const item = shortcuts.find((s) => s.id === editing?.id);
  return <LinkForm title={item ? 'Sửa lối tắt' : 'Thêm lối tắt'} back={null} initial={item ?? null}
    onSave={({ title, url }) => useStore.setState({ shortcuts: item ? shortcuts.map((s) => (s.id === item.id ? { ...s, title, url } : s)) : [...shortcuts, { id: newId(), title, url }] })}
    {...(item ? { onDelete: () => useStore.setState({ shortcuts: shortcuts.filter((s) => s.id !== item.id) }) } : {})} />;
}

/* ---- Lịch sử ---- */
const HOUR = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
export function History() {
  const { history } = useStore();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(200);
  const wanted = useDeferredValue(query);
  const found = useMemo(() => search(history, wanted), [history, wanted]);
  const now = Date.now();
  let day = '';
  return (
    <Screen title="Lịch sử" actions={<button type="button" className="text-button danger" disabled={history.length === 0} onClick={() => show('clear')}>Xóa…</button>}>
      <SearchBox label="Tìm trong lịch sử" value={query} onChange={setQuery} />
      {found.length === 0 && <Empty>{query ? 'Không tìm thấy trang nào.' : 'Chưa có lịch sử.'}</Empty>}
      {found.slice(0, limit).map((h) => {
        const title = dayTitle(h.time, now);
        const heading = title === day ? null : <h2 className="group">{title}</h2>;
        day = title;
        return (
          <div key={`${h.time}${h.url}`}>
            {heading}
            <Row icon={<SiteIcon url={h.url} />} title={h.title} detail={`${HOUR.format(h.time)} · ${hostOf(h.url)}`} onClick={() => openHere(h.url)}
              actions={<IconButton label={`Xóa ${h.title} khỏi lịch sử`} onClick={() => useStore.setState({ history: history.filter((x) => x !== h) })}><X /></IconButton>} />
          </div>
        );
      })}
      {found.length > limit && <button type="button" className="text-button center" onClick={() => setLimit(limit + 200)}>Xem thêm</button>}
    </Screen>
  );
}

/* ---- Tải xuống ---- */
export function Downloads() {
  const { downloads, platform } = useStore();
  return (
    <Screen title="Tải xuống" actions={downloads.some((d) => d.status !== 'running') && <button type="button" className="text-button" onClick={() => useStore.setState({ downloads: downloads.filter((d) => d.status === 'running') })}>Dọn danh sách</button>}>
      <p className="muted note">{platform === 'ios' ? 'File nằm trong ứng dụng Tệp, mục Trên iPhone hoặc Trên iPad, thư mục WebCRM.' : 'File nằm trong thư mục Tải xuống (Download) của máy.'}</p>
      {downloads.length === 0 && <Empty>Chưa tải file nào.</Empty>}
      {downloads.map((d) => (
        <div key={d.id}>
          <Row icon={<Download size={20} aria-hidden />} title={d.name}
            detail={d.status === 'done' ? `Đã xong ${formatSize(d.total || d.received)}` : d.status === 'failed' ? 'Không tải được' : `Đang tải ${formatSize(d.received)}${d.total > 0 ? ` / ${formatSize(d.total)}` : ''}`}
            onClick={() => { if (d.status === 'done') send('downloadOpen', { id: d.id }); }}
            actions={<IconButton label={d.status === 'running' ? `Hủy tải ${d.name}` : `Bỏ ${d.name} khỏi danh sách`} onClick={() => {
              if (d.status === 'running') send('downloadCancel', { id: d.id });
              useStore.setState({ downloads: downloads.filter((x) => x.id !== d.id) });
            }}><X /></IconButton>} />
          {d.status === 'running' && <progress max={d.total > 0 ? d.total : undefined} value={d.total > 0 ? d.received : undefined} />}
        </div>
      ))}
    </Screen>
  );
}
