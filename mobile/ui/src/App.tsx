import { AlertTriangle, Ban, ShieldAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BottomBar, FindBar, Suggestions, TabStrip, TopBar } from './Bars';
import { AccountPanel } from './AccountPanel';
import { AiPanel, AiSettingsPanel } from './AiPanel';
import { PageBars } from './PageBars';
import { PasswordsPanel } from './PasswordsPanel';
import { Home } from './Home';
import { Bookmarks, Downloads, EditBookmark, EditShortcut, History, Menu, Tabs } from './Panels';
import { ClearData, SettingsPanel } from './Settings';
import { send } from './native';
import { BLOCK_TEXT, siteOf, type SafetyCategory } from '../../../shared/safety';
import { blockedAs } from './model';
import { activeTab, goBack, openAnyway, reload, useStore } from './store';

/** Từ độ rộng này (iPad, máy tính bảng, điện thoại gập đang mở) thì dùng dãy tab phía trên thay cho thanh dưới. */
const WIDE = '(min-width: 700px) and (min-height: 500px)';

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = (): void => setOn(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, [query]);
  return on;
}

export function App() {
  const s = useStore();
  const wide = useMedia(WIDE);
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  const content = useRef<HTMLElement>(null);
  const tab = activeTab(s);
  const isPrivate = tab?.private ?? false;
  const blocked = blockedAs(tab?.error ?? null);
  const dark = isPrivate || (s.settings.theme === 'auto' ? s.systemDark ?? systemDark : s.settings.theme === 'dark');
  /** Khung web nằm trên giao diện, nên phải ẩn đi khi giao diện cần cả vùng nội dung. */
  const covered = s.typing || (s.panel !== null && s.panel !== 'menu');
  const shown = tab?.live && tab.url && !tab.error && !covered ? tab.id : null;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset['theme'] = dark ? 'dark' : 'light';
    root.dataset['accent'] = s.settings.accent;
    root.toggleAttribute('data-private', isPrivate);
    if (s.ready) send('theme', { mode: s.settings.theme, dark });
  }, [dark, isPrivate, s.settings.theme, s.settings.accent, s.ready]);

  useEffect(() => {
    if (!s.ready || !content.current) return;
    let last = '';
    const measure = (): void => {
      const { x, y, width, height } = content.current!.getBoundingClientRect();
      const key = [x, y, width, height].join();
      if (key !== last && width > 0 && height > 0) send('layout', { x, y, width, height });
      last = key;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(content.current);
    observer.observe(document.body);
    measure();
    return () => observer.disconnect();
  }, [s.ready, Boolean(tab), wide, s.insets]);

  useEffect(() => { if (s.ready) send('tabShow', { id: shown }); }, [shown, s.ready]);

  if (!s.ready || !tab) return null;
  const { top, bottom, left, right, keyboard } = s.insets;
  const pad = { paddingTop: top, paddingBottom: bottom, paddingLeft: left, paddingRight: right };
  const menu = s.panel === 'menu' && <Menu tab={tab} />;
  return (
    <>
      <div className="app" style={pad} aria-hidden={covered && !s.typing}>
        {wide && <TabStrip />}
        <TopBar tab={tab} wide={wide} />
        {!s.typing && <PageBars tab={tab} />}
        <div className="middle">
          <main ref={content} className="content">
            {!tab.url ? <Home isPrivate={isPrivate} /> : blocked ? <BlockedPage url={tab.url} category={blocked} /> : tab.error ? <ErrorPage url={tab.url} message={tab.error.message} waiting={tab.loading} /> : null}
            {s.typing && <Suggestions isPrivate={isPrivate} />}
          </main>
          {wide && menu}
        </div>
        {!wide && menu}
        {s.find && <FindBar id={tab.id} find={s.find} />}
        {!wide && !keyboard && !s.typing && <BottomBar tab={tab} />}
        {s.toast && !(s.panel && s.panel !== 'menu') && <div className="toast" role="status">{s.toast}</div>}
      </div>
      {s.panel && s.panel !== 'menu' && (
        <div className="panel" style={pad}>
          {s.panel === 'tabs' && <Tabs />}
          {s.panel === 'bookmarks' && <Bookmarks />}
          {s.panel === 'history' && <History />}
          {s.panel === 'downloads' && <Downloads />}
          {s.panel === 'settings' && <SettingsPanel />}
          {s.panel === 'clear' && <ClearData />}
          {s.panel === 'account' && <AccountPanel />}
          {s.panel === 'ai' && <AiPanel />}
          {s.panel === 'ai-settings' && <AiSettingsPanel />}
          {s.panel === 'passwords' && <PasswordsPanel />}
          {s.panel === 'edit-bookmark' && <EditBookmark />}
          {s.panel === 'edit-shortcut' && <EditShortcut />}
          {s.toast && <div className="toast" role="status">{s.toast}</div>}
        </div>
      )}
    </>
  );
}

function BlockedPage({ url, category }: { url: string; category: SafetyCategory }) {
  const danger = category === 'danger';
  const Icon = danger ? ShieldAlert : Ban;
  return (
    <div className={`error-page${danger ? ' blocked-danger' : ''}`} role="alert">
      <Icon size={48} aria-hidden />
      <h1>{BLOCK_TEXT[category].title}</h1>
      <p className="break"><b>{siteOf(url)}</b></p>
      <p>{BLOCK_TEXT[category].text}</p>
      <button type="button" className="primary" onClick={goBack}>Rời khỏi trang này</button>
      {danger && <button type="button" className="plain" onClick={openAnyway}>Tôi hiểu rủi ro, vẫn mở</button>}
    </div>
  );
}

function ErrorPage({ url, message, waiting }: { url: string; message: string; waiting: boolean }) {
  // Đang xem có mở lại được bằng DNS bảo mật không.
  if (waiting) return <div className="error-page" role="status"><p className="muted">Đang thử mở lại trang…</p></div>;
  return (
    <div className="error-page">
      <AlertTriangle size={44} aria-hidden />
      <h1>Không mở được trang này</h1>
      <p>{message}</p>
      <p className="muted break">{url}</p>
      <button type="button" className="primary" onClick={reload}>Thử lại</button>
    </div>
  );
}
