import { join } from 'node:path';
import { app, dialog } from 'electron';
import { AdLists } from './adblock/ad-lists';
import { BookmarkIcons } from './bookmark-icons';
import { extensionBrowser } from './extensions/browser';
import { registerIpc } from './ipc/register';
import { MEDIA_MIME } from './media/media-download';
import { MediaService } from './media/media-service';
import { installApplicationMenu } from './menu';
import { PermissionManager } from './permission-manager';
import { ProfileManager } from './profile-manager';
import { SafetyGuard } from './safety/safety-guard';
import { registerScheme } from './protocol';
import { SessionManager } from './session-manager';
import { SyncManager } from './sync-manager';
import { configuredRepository, Updater } from './updater';
import { WindowManager } from './window-manager';

app.setName('WebCRM');
if (process.platform === 'win32') app.setAppUserModelId('com.webcrm.browser');
registerScheme();
// Mọi trang vốn đã chạy trong sandbox; lệnh này áp dụng cả cho phần chạy nền của tiện ích, nơi preload chỉ được nạp khi có sandbox.
app.enableSandbox();

// Hàng rào chung: không nơi nào được nhúng <webview>.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

async function start(): Promise<void> {
  let windows: WindowManager;
  const media = new MediaService({
    onToolsChanged: () => windows.pushAll(),
    onFailed: (profile, message) => windows.of(profile).at(-1)?.notify(message, { panel: 'downloads' })
  });
  const safety = new SafetyGuard({
    bundled: join(app.getAppPath(), 'resources/blocklist.bin'),
    downloaded: join(app.getPath('userData'), 'blocklist.bin'),
    repository: configuredRepository() ?? ''
  });
  const ads = new AdLists({
    bundled: join(app.getAppPath(), 'resources/adblock.json.gz'),
    downloaded: join(app.getPath('userData'), 'adblock.json.gz'),
    directory: join(app.getPath('userData'), 'ad-blocker'),
    repository: configuredRepository() ?? ''
  });
  const sessions = new SessionManager();
  const permissions = new PermissionManager({
    onPromptsChanged: (contents) => windows.byTab(contents)?.onPromptsChanged(),
    onRefused: (contents, message) => windows.byTab(contents)?.notify(message)
  });
  const profiles = new ProfileManager(join(app.getPath('userData'), 'webcrm.db'), sessions, permissions, {
    onChanged: (topic) => windows.libraryChanged(topic),
    onOpened: (profile) => {
      sync.open(profile);
      icons.open(profile);
    },
    onRemoving: (id) => {
      sync.close(id);
      icons.close(id);
    },
    onDownloaded: (profile, { fileName }) => {
      if (!profile.prefs.get('downloads.showNotification')) return;
      windows.of(profile).at(-1)?.notify(`Đã tải xong ${fileName}`, { panel: 'downloads' });
    },
    // Tab mở ra chỉ để tải file thì không còn gì để hiện.
    onDownloadStarted: (contents) => windows.byTab(contents)?.closeIfBlank(contents),
    refusesDownload: (profile, urls) => {
      if (!urls.some((url) => safety.check(url, profile) === 'danger')) return false;
      windows.of(profile).at(-1)?.notify('Đã chặn một file từ trang nguy hiểm.');
      return true;
    },
    media: {
      handles: (record) => record.mimeType === MEDIA_MIME,
      restart: (profile, record) => media.restart(profile, record),
      discard: (record) => media.discard(record)
    },
    browserFor: (profile) => extensionBrowser(() => windows, profile)
  }, ads);
  const icons = new BookmarkIcons(({ id }) => {
    windows.libraryChanged('bookmarks');
    sync.changed(id);
  }, (url, profile) => safety.check(url, profile) !== null);
  const sync = new SyncManager((topic) => {
    windows.libraryChanged(topic);
    if (topic === 'bookmarks') icons.schedule();
  });
  const updater = new Updater({
    onChanged: () => windows.pushAll(),
    onFound: (version) => windows.announceUpdate(version),
    mayCheck: () => windows.mayCheckUpdates
  });
  windows = new WindowManager(sessions, profiles, permissions, join(app.getAppPath(), 'build/icon.png'), () => updater.state, (id) => {
    sync.changed(id);
    icons.schedule();
  }, media, safety, ads);
  app.on('will-quit', () => {
    sync.closeAll();
    icons.closeAll();
    profiles.close();
  });
  app.on('browser-window-focus', () => {
    sync.refresh();
    icons.schedule();
  });

  registerIpc(windows, updater, sync, media, ads);
  installApplicationMenu((action) => windows.runShortcut(action));
  // Đợi tiện ích nạp xong để chúng kịp chặn quảng cáo ở các tab được mở lại, nhưng không để một tiện ích lỗi giữ cửa sổ quá lâu.
  const first = profiles.last();
  await Promise.race([Promise.all([first.adblock.ready, first.extensions?.ready]), new Promise((done) => setTimeout(done, 4000))]);
  windows.openProfile(first);
  updater.start();
  safety.start();
  ads.start();
  if (profiles.problem) {
    void dialog.showMessageBox({ type: 'warning', message: 'Có vấn đề với dữ liệu WebCRM', detail: profiles.problem });
  }

  app.on('second-instance', () => windows.showLast());
  app.on('activate', () => {
    if (windows.count === 0) windows.showLast();
  });
  // WindowManager tự quyết định khi nào thoát; giữ ứng dụng sống trên macOS.
  app.on('window-all-closed', () => undefined);
}

if (app.requestSingleInstanceLock()) void app.whenReady().then(start);
else app.quit();
