import { join } from 'node:path';
import { app, dialog } from 'electron';
import { registerIpc } from './ipc/register';
import { installApplicationMenu } from './menu';
import { PermissionManager } from './permission-manager';
import { ProfileManager } from './profile-manager';
import { registerScheme } from './protocol';
import { SessionManager } from './session-manager';
import { Updater } from './updater';
import { WindowManager } from './window-manager';

app.setName('WebCRM');
if (process.platform === 'win32') app.setAppUserModelId('com.webcrm.browser');
registerScheme();

// Hàng rào chung: không nơi nào được nhúng <webview>.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

function start(): void {
  let windows: WindowManager;
  const sessions = new SessionManager();
  const permissions = new PermissionManager({
    onPromptsChanged: (contents) => windows.byTab(contents)?.onPromptsChanged(),
    onRefused: (contents, message) => windows.byTab(contents)?.notify(message)
  });
  const profiles = new ProfileManager(join(app.getPath('userData'), 'webcrm.db'), sessions, permissions, {
    onChanged: (topic) => windows.libraryChanged(topic),
    onDownloaded: (profile, { fileName }) => {
      if (!profile.prefs.get('downloads.showNotification')) return;
      windows.of(profile).at(-1)?.notify(`Đã tải xong ${fileName}`, { panel: 'downloads' });
    },
    // Tab mở ra chỉ để tải file thì không còn gì để hiện.
    onDownloadStarted: (contents) => windows.byTab(contents)?.closeIfBlank(contents)
  });
  const updater = new Updater({
    onChanged: () => windows.pushAll(),
    onFound: (version) => windows.announceUpdate(version),
    mayCheck: () => windows.mayCheckUpdates
  });
  windows = new WindowManager(sessions, profiles, permissions, join(app.getAppPath(), 'build/icon.png'), () => updater.state);
  app.on('will-quit', () => profiles.close());

  registerIpc(windows, updater);
  installApplicationMenu((action) => windows.runShortcut(action));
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
