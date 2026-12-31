import { join } from 'node:path';
import { app, dialog } from 'electron';
import { BookmarkIcons } from './bookmark-icons';
import { extensionBrowser } from './extensions/browser';
import { registerIpc } from './ipc/register';
import { MEDIA_MIME } from './media/media-download';
import { MediaService } from './media/media-service';
import { installApplicationMenu } from './menu';
import { PermissionManager } from './permission-manager';
import { ProfileManager } from './profile-manager';
import { registerScheme } from './protocol';
import { SessionManager } from './session-manager';
import { SyncManager } from './sync-manager';
import { Updater } from './updater';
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
    media: {
      handles: (record) => record.mimeType === MEDIA_MIME,
      restart: (profile, record) => media.restart(profile, record),
      discard: (record) => media.discard(record)
    },
    browserFor: (profile) => extensionBrowser(() => windows, profile)
  });
  const icons = new BookmarkIcons(({ id }) => {
    windows.libraryChanged('bookmarks');
    sync.changed(id);
  });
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
  }, media);
  app.on('will-quit', () => {
    sync.closeAll();
    icons.closeAll();
    profiles.close();
  });
  app.on('browser-window-focus', () => {
    sync.refresh();
    icons.schedule();
  });

  registerIpc(windows, updater, sync, media);
  installApplicationMenu((action) => windows.runShortcut(action));
  // Đợi tiện ích nạp xong để chúng kịp chặn quảng cáo ở các tab được mở lại, nhưng không để một tiện ích lỗi giữ cửa sổ quá lâu.
  await Promise.race([profiles.last().extensions?.ready, new Promise((done) => setTimeout(done, 4000))]);
  windows.openProfile(profiles.last());
  updater.start();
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
