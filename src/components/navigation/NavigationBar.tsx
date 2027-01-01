import { ArrowLeft, ArrowRight, CircleArrowUp, EllipsisVertical, House, PanelLeft, RotateCw, Settings, Sparkles, X } from 'lucide-react';
import { AdBlockButton } from '../adblock/AdBlockButton';
import { DownloadButton } from '../downloads/DownloadButton';
import { setPreference, usePreference } from '../../stores/preferences';
import { togglePanel, usePanelStore } from '../../stores/panel-store';
import { useActiveTab, useBrowserStore } from '../../stores/browser-store';
import { MediaButton } from '../media/MediaButton';
import { ExtensionButtons } from '../extensions/ExtensionButtons';
import { BookmarkSourcesButton } from '../bookmarks/BookmarkSourcesButton';
import { IconButton } from '../browser/IconButton';
import { PasswordButton } from '../passwords/PasswordButton';
import { ProfileButton } from '../profiles/ProfileButton';
import { AddressBar } from './AddressBar';

export function NavigationBar() {
  const tab = useActiveTab();
  const { command } = window.webcrm;
  const sidebar = usePreference('sidebar.show');
  const showAi = usePreference('ai.button');
  /** Nhắc lâu dài cho người ít khi đóng WebCRM, sau khi thông báo đã được ẩn. */
  const updateReady = useBrowserStore(({ update }) => update.status === 'ready' && update.way !== 'manual');
  const aiOpen = usePanelStore((s) => s.panel === 'ai');
  return (
    <nav aria-label="Điều hướng" className="flex h-12 items-center gap-1 px-2">
      <IconButton icon={PanelLeft} label={sidebar ? 'Ẩn thanh bên' : 'Hiện thanh bên'} onClick={() => void setPreference('sidebar.show', !sidebar)} />
      <IconButton icon={ArrowLeft} label="Quay lại" disabled={!tab?.canGoBack} onClick={() => void command('back')} />
      <IconButton icon={ArrowRight} label="Tiến tới" disabled={!tab?.canGoForward} onClick={() => void command('forward')} />
      {tab?.loading
        ? <IconButton icon={X} label="Dừng tải" onClick={() => void command('stop')} />
        : <IconButton icon={RotateCw} label="Tải lại" onClick={() => void command('reload')} />}
      <IconButton icon={House} label="Trang chủ" onClick={() => void command('home')} />
      <AddressBar />
      {showAi && <IconButton icon={Sparkles} label={aiOpen ? 'Đóng trợ lý AI' : 'Trợ lý AI'} onClick={() => togglePanel('ai')} />}
      <BookmarkSourcesButton />
      <PasswordButton />
      <MediaButton />
      <AdBlockButton />
      <ExtensionButtons />
      <DownloadButton />
      <ProfileButton />
      {updateReady && <IconButton icon={CircleArrowUp} label="Cập nhật WebCRM ngay" onClick={() => void window.webcrm.updates.open()} />}
      <IconButton icon={Settings} label="Cài đặt" onClick={() => void command('open-settings')} />
      <IconButton icon={EllipsisVertical} label="Menu WebCRM" onClick={() => void command('show-main-menu')} />
    </nav>
  );
}
