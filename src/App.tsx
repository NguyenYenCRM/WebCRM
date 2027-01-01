import { useEffect, useRef } from 'react';
import { BookmarksBar } from './components/bookmarks/BookmarksBar';
import { ErrorPanel } from './components/browser/ErrorPanel';
import { NoticeBar } from './components/browser/NoticeBar';
import { WindowControls } from './components/browser/WindowControls';
import { SplitView } from './components/browser/SplitView';
import { ReaderPage } from './components/reader/ReaderPage';
import { GroupEditor } from './components/tabs/GroupEditor';
import { TabSearch } from './components/tabs/TabSearch';
import { RequestDialog } from './components/tools/RequestDialog';
import { InstallDialog } from './components/extensions/InstallDialog';
import { NavigationBar } from './components/navigation/NavigationBar';
import { AccountPicker } from './components/passwords/AccountPicker';
import { PasswordBar } from './components/passwords/PasswordBar';
import { ClearDataDialog } from './components/privacy/ClearDataDialog';
import { PermissionBar } from './components/privacy/PermissionBar';
import { PANEL_REM } from './components/sidebar/PanelParts';
import { AiPanel } from './components/ai/AiPanel';
import { LibraryPanel } from './components/sidebar/SidePanel';
import { TabStrip } from './components/tabs/TabStrip';
import { Dialog } from './components/browser/Dialog';
import { FindBar } from './components/navigation/FindBar';
import { ProfileManager } from './components/profiles/ProfileManager';
import { TranslateBar } from './components/translate/TranslateBar';
import { Sidebar, SIDEBAR_REM } from './components/sidebar/Sidebar';
import { NewTabPage } from './pages/NewTabPage';
import { PrivatePage } from './pages/PrivatePage';
import { showSettingsSection } from './pages/settings-section';
import { SettingsPage } from './pages/SettingsPage';
import { closeDialog, openDialog, useDialogStore, type DialogName } from './stores/dialog-store';
import { usePreference } from './stores/preferences';
import { useAiWidth } from './hooks/useAiWidth';
import { useContentInsets } from './hooks/useContentInsets';
import { connectPanelStore, usePanelStore } from './stores/panel-store';
import { connectBrowserStore, useActiveTab, useBrowserStore } from './stores/browser-store';

export function App() {
  const chrome = useRef<HTMLElement>(null);
  const tab = useActiveTab();
  const panel = usePanelStore((s) => s.panel);
  const ai = useAiWidth();
  const showBar = usePreference('bookmarks.showBar');
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  const fullscreen = useBrowserStore((s) => s.fullscreen);
  const split = useBrowserStore((s) => s.split);
  const groups = useBrowserStore((s) => s.groups);
  const dialog = useDialogStore((s) => s.dialog);
  const sidebar = usePreference('sidebar.show');
  const scale = Number(usePreference('appearance.scale')) / 100;
  const mac = window.webcrm.platform === 'darwin';

  useEffect(connectBrowserStore, []);
  useEffect(connectPanelStore, []);
  useContentInsets(chrome, Math.round(16 * scale * ((sidebar ? SIDEBAR_REM : 0) + (panel && panel !== 'ai' ? PANEL_REM : 0))), panel === 'ai' ? ai.width : 0);
  useEffect(() => window.webcrm.onUiEvent((event) => {
    if (event === 'open-sync') showSettingsSection('sync');
    if (event === 'open-passwords') showSettingsSection('passwords');
    if (event === 'open-extensions') showSettingsSection('extensions');
    if (event === 'open-autofill') showSettingsSection('autofill');
    if (event === 'open-profiles' || event === 'open-clear-data' || event === 'search-tabs' || event.startsWith('edit-group:')) openDialog(event as DialogName);
  }), []);

  // Khai báo cuối cùng để chạy sau khi mọi thành phần đã nghe sự kiện.
  useEffect(() => void window.webcrm.command('ui-ready'), []);

  const editing = dialog?.startsWith('edit-group:') ? groups.find((g) => dialog === `edit-group:${g.id}`) : undefined;
  const page = (
    <>
      {tab?.error && <ErrorPanel error={tab.error} />}
      {tab?.page === 'newtab' && (isPrivate ? <PrivatePage /> : <NewTabPage />)}
      {tab?.page === 'settings' && <SettingsPage />}
      {tab?.reader && <ReaderPage key={`${tab.id} ${tab.url}`} tabId={tab.id} />}
    </>
  );

  return (
    <div className="flex h-full flex-col">
      <header ref={chrome} className="chrome-surface shrink-0">
        <div className={`drag flex h-10 items-center gap-2 ${mac && !fullscreen ? 'pl-20' : 'pl-3'}`}>
          <img src="/logo-small.svg" alt="" className="size-5 shrink-0" draggable={false} />
          <span className="mr-1 shrink-0 text-[0.8125rem] font-semibold text-blue-800 dark:text-blue-300">WebCRM</span>
          <TabStrip />
          {/* Khoảng trống luôn có để nắm kéo cửa sổ, kể cả khi thanh tab đã đầy. */}
          <div className="w-8 shrink-0" />
          {!mac && <WindowControls />}
        </div>
        <NavigationBar />
        {showBar && <BookmarksBar />}
        <FindBar />
        <PermissionBar />
        <PasswordBar />
        <TranslateBar />
        <NoticeBar />
      </header>
      {/* Vùng này trong suốt; trang web nằm đè lên, trừ trang nội bộ và trang lỗi. */}
      <div className="flex min-h-0 flex-1">
        {sidebar && <Sidebar />}
        {panel && panel !== 'ai' && <LibraryPanel panel={panel} />}
        <div className="min-w-0 flex-1">
          {split ? <SplitView split={split}>{page}</SplitView> : page}
        </div>
        {panel === 'ai' && <AiPanel />}
      </div>
      {dialog === 'open-profiles' && <Dialog title="Hồ sơ" onClose={closeDialog}><ProfileManager onDone={closeDialog} /></Dialog>}
      <AccountPicker />
      {dialog === 'search-tabs' && <TabSearch onClose={closeDialog} />}
      {editing && <GroupEditor key={editing.id} group={editing} onClose={closeDialog} />}
      <RequestDialog />
      <InstallDialog />
      {dialog === 'open-clear-data' && <ClearDataDialog onClose={closeDialog} />}
    </div>
  );
}
