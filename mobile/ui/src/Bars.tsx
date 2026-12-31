import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Clock, Copy, Globe, House, Lock, MoreHorizontal, Plus, RotateCw, Search, Star, Unlock, VenetianMask, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildSearchUrl, resolveInput } from '../../../shared/address';
import { hostOf, search, type Tab } from './model';
import { native, send } from './native';
import { closeTab, currentEngine, go, goBack, goHome, openTab, reload, selectTab, stopFind, toggleBookmark, useStore } from './store';
import { SiteIcon } from './SiteIcon';

const togglePanel = (panel: 'tabs' | 'menu'): void => useStore.setState((s) => ({ panel: s.panel === panel ? null : panel, typing: false }));

export function TopBar({ tab, wide }: { tab: Tab; wide: boolean }) {
  const { typing, bookmarks, tabs } = useStore();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const saved = bookmarks.some((b) => b.url === tab.url);
  const secure = tab.url.startsWith('https:');

  useEffect(() => { useStore.setState({ typed: text }); }, [text]);
  useEffect(() => { if (!typing) input.current?.blur(); }, [typing]);
  const focus = (): void => {
    setText(tab.url);
    useStore.setState({ typing: true, panel: null });
    requestAnimationFrame(() => { if (document.activeElement === input.current) input.current?.select(); });
  };
  return (
    <header className="top-bar">
      {wide && (
        <>
          <IconButton label="Quay lại" disabled={!tab.url} onClick={goBack}><ArrowLeft /></IconButton>
          <IconButton label="Tiến tới" disabled={!tab.forward} onClick={() => send('tabForward', { id: tab.id })}><ArrowRight /></IconButton>
          <IconButton label="Trang chủ" onClick={goHome}><House /></IconButton>
        </>
      )}
      <form className="address" role="search" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { input.current?.blur(); go(text); } }}>
        {typing || !tab.url ? <Search size={17} aria-hidden /> : secure ? <Lock size={15} aria-label="Kết nối bảo mật" /> : <Unlock size={15} className="warn" aria-label="Kết nối không bảo mật" />}
        <input
          ref={input} aria-label="Địa chỉ hoặc từ khóa" placeholder="Tìm kiếm hoặc nhập địa chỉ" type="text" inputMode="url" enterKeyHint="go"
          autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
          value={typing ? text : tab.url ? hostOf(tab.url) : ''} onFocus={focus} onChange={(e) => setText(e.target.value)}
        />
        {typing
          ? text && <IconButton label="Xóa chữ đang gõ" small onPointerDown={(e) => e.preventDefault()} onClick={() => { setText(''); input.current?.focus(); }}><X /></IconButton>
          : tab.url && (tab.loading
            ? <IconButton label="Dừng tải" small onClick={() => send('tabStop', { id: tab.id })}><X /></IconButton>
            : <IconButton label="Tải lại" small onClick={reload}><RotateCw /></IconButton>)}
        {tab.loading && !typing && <span className="progress" style={{ width: `${Math.max(8, tab.progress)}%` }} />}
      </form>
      {typing
        ? <button type="button" className="text-button" onClick={() => useStore.setState({ typing: false })}>Hủy</button>
        : (
          <>
            {tab.url && <IconButton label={saved ? 'Sửa dấu trang' : 'Lưu dấu trang'} onClick={toggleBookmark}><Star className={saved ? 'filled' : ''} /></IconButton>}
            {wide && <TabsButton count={tabs.length} />}
            {wide && <IconButton label="Menu" onClick={() => togglePanel('menu')}><MoreHorizontal /></IconButton>}
          </>
        )}
    </header>
  );
}

export function BottomBar({ tab }: { tab: Tab }) {
  const count = useStore((s) => s.tabs.length);
  return (
    <nav className="bottom-bar" aria-label="Thanh công cụ">
      <IconButton label="Quay lại" disabled={!tab.url} onClick={goBack}><ArrowLeft /></IconButton>
      <IconButton label="Tiến tới" disabled={!tab.forward} onClick={() => send('tabForward', { id: tab.id })}><ArrowRight /></IconButton>
      <IconButton label="Trang chủ" onClick={goHome}><House /></IconButton>
      <TabsButton count={count} />
      <IconButton label="Menu" onClick={() => togglePanel('menu')}><MoreHorizontal /></IconButton>
    </nav>
  );
}

const TabsButton = ({ count }: { count: number }) => (
  <button type="button" className="icon-button" aria-label={`${count} tab đang mở`} onClick={() => togglePanel('tabs')}><span className="tab-count">{count > 99 ? '99+' : count}</span></button>
);

export function TabStrip() {
  const { tabs, active } = useStore();
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { strip.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [active, tabs.length]);
  return (
    <div className="tab-strip">
      <div ref={strip} role="tablist" aria-label="Các tab đang mở">
        {tabs.map((t) => (
          <div key={t.id} className={`strip-tab ${t.id === active ? 'on' : ''}`}>
            <button type="button" role="tab" aria-selected={t.id === active} onClick={() => selectTab(t.id)}>
              {t.private ? <VenetianMask size={16} aria-label="Riêng tư" /> : <SiteIcon url={t.url} small />}
              <span>{t.title || (t.url ? hostOf(t.url) : 'Tab mới')}</span>
            </button>
            <IconButton label={`Đóng tab ${t.title || 'mới'}`} small onClick={() => closeTab(t.id)}><X /></IconButton>
          </div>
        ))}
      </div>
      <IconButton label="Tab mới" onClick={() => openTab()}><Plus /></IconButton>
    </div>
  );
}

export function FindBar({ id, find }: { id: string; find: { index: number; count: number } }) {
  const [text, setText] = useState('');
  const ios = useStore((s) => s.platform === 'ios');
  // iPhone và iPad có thanh tìm riêng của hệ điều hành nên không dùng thanh này.
  if (ios) return null;
  return (
    <form className="find-bar" onSubmit={(e) => { e.preventDefault(); send('findNext', { id, forward: true }); }}>
      <input autoFocus aria-label="Tìm trong trang" placeholder="Tìm trong trang" value={text} enterKeyHint="search" autoCapitalize="none" autoCorrect="off"
        onChange={(e) => { setText(e.target.value); send('find', { id, text: e.target.value }); }} />
      <span className="muted" role="status">{text ? `${find.count ? find.index + 1 : 0}/${find.count}` : ''}</span>
      <IconButton label="Kết quả trước" disabled={!find.count} onClick={() => send('findNext', { id, forward: false })}><ChevronUp /></IconButton>
      <IconButton label="Kết quả sau" disabled={!find.count} onClick={() => send('findNext', { id, forward: true })}><ChevronDown /></IconButton>
      <IconButton label="Đóng tìm kiếm" onClick={stopFind}><X /></IconButton>
    </form>
  );
}

/** Đọc phản hồi OpenSearch: ["từ khóa", ["gợi ý 1", ...]]. */
function parseOpenSearch(body: unknown): string[] {
  if (!Array.isArray(body) || !Array.isArray(body[1])) return [];
  return body[1].filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 200).slice(0, 6);
}

export function Suggestions({ isPrivate }: { isPrivate: boolean }) {
  const s = useStore();
  const text = s.typed.trim();
  const tab = s.tabs.find((t) => t.id === s.active);
  const engine = currentEngine(s);
  const resolved = useMemo(() => resolveInput(text), [text]);
  const unchanged = text === tab?.url;
  const [remote, setRemote] = useState<string[]>([]);
  // Không gửi địa chỉ website, hay chữ gõ trong tab riêng tư, cho công cụ tìm kiếm.
  const query = s.settings.suggestions && !isPrivate && resolved?.kind === 'search' && engine.suggest ? resolved.query : '';
  useEffect(() => {
    if (!query) return setRemote([]);
    let stale = false;
    const timer = setTimeout(() => {
      native('fetchText', { url: buildSearchUrl(engine.suggest!, query), limit: 100_000 })
        .then((r) => { if (!stale) setRemote(r.ok ? parseOpenSearch(JSON.parse(r.text)) : []); })
        .catch(() => { if (!stale) setRemote([]); });
    }, 200);
    return () => { stale = true; clearTimeout(timer); };
  }, [query, engine.suggest]);

  const local = useMemo(() => {
    if (!text || unchanged) return [];
    const marks = search(s.bookmarks, text, 4).map((b) => ({ ...b, kind: 'star' as const }));
    const seen = new Set(marks.map((b) => b.url));
    const visits = search(s.history, text, 30).filter((h) => !seen.has(h.url) && seen.add(h.url)).slice(0, 4).map((h) => ({ ...h, kind: 'clock' as const }));
    return [...marks, ...visits];
  }, [text, unchanged, s.bookmarks, s.history]);

  return (
    <div className="suggestions">
      {unchanged && tab?.url && (
        <button type="button" className="row" onClick={() => { send('copy', { text: tab.url }); useStore.setState({ typing: false }); }}>
          <Copy size={18} aria-hidden /><span className="row-text"><b>Sao chép địa chỉ trang này</b><small>{tab.url}</small></span>
        </button>
      )}
      {!unchanged && resolved && (
        <button type="button" className="row" onClick={() => go(text)}>
          {resolved.kind === 'url' ? <Globe size={18} aria-hidden /> : <Search size={18} aria-hidden />}
          <span className="row-text"><b>{resolved.kind === 'url' ? text : resolved.query}</b><small>{resolved.kind === 'url' ? 'Mở địa chỉ' : `Tìm trên ${engine.name}`}</small></span>
        </button>
      )}
      {local.map((l) => (
        <button key={`${l.kind}${l.url}`} type="button" className="row" onClick={() => go(l.url)}>
          {l.kind === 'star' ? <Star size={18} aria-label="Dấu trang" /> : <Clock size={18} aria-label="Lịch sử" />}
          <span className="row-text"><b>{l.title}</b><small>{l.url}</small></span>
        </button>
      ))}
      {remote.filter((r) => r !== text).map((r) => (
        <button key={r} type="button" className="row" onClick={() => go(`?${r}`)}><Search size={18} aria-hidden /><span className="row-text"><b>{r}</b></span></button>
      ))}
    </div>
  );
}

export function IconButton({ label, small, ...props }: { label: string; small?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" aria-label={label} className={`icon-button ${small ? 'small' : ''}`} {...props} />;
}
