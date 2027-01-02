import './keychain-first';
import { join } from 'node:path';
import { app, dialog, webContents } from 'electron';
import { AiService } from './ai/service';
import { AdLists } from './adblock/ad-lists';
import { BookmarkIcons } from './bookmark-icons';
import { extensionBrowser } from './extensions/browser';
import { registerIpc } from './ipc/register';
import { MEDIA_MIME } from './media/media-download';
import { MediaService } from './media/media-service';
import { installApplicationMenu } from './menu';
import { PermissionManager } from './permission-manager';
import { PasswordManager } from './passwords/password-manager';
import { autoFill, importForEmail } from './tools/import-browsers';
import { offerBookmarks } from './library-actions';
import { ProfileManager } from './profile-manager';
import { SafetyGuard } from './safety/safety-guard';
import { SecureDns } from './secure-dns';
import { registerScheme } from './protocol';
import { SessionManager } from './session-manager';
import { SyncManager } from './sync-manager';
import { TranslateService } from './translate/translate-service';
import { configuredRepository, Updater } from './updater';
import { accelerationWanted } from './tools/acceleration';
import { urlFromArguments } from './tools/default-browser';
import { PageRequests } from './tools/page-requests';
import { allowScreenShare } from './tools/screen-share';
import { WindowManager } from './window-manager';

app.setName('WebCRM');
if (process.platform === 'win32') app.setAppUserModelId('com.webcrm.browser');
registerScheme();
// Mọi trang vốn đã chạy trong sandbox; lệnh này áp dụng cả cho phần chạy nền của tiện ích, nơi preload chỉ được nạp khi có sandbox.
app.enableSandbox();
if (!accelerationWanted()) app.disableHardwareAcceleration();

/** macOS gửi địa chỉ cần mở qua sự kiện này, có khi trước cả lúc ứng dụng sẵn sàng. */
let openExternal: ((url: string) => void) | null = null;
let waitingUrl = urlFromArguments(process.argv);
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (!/^https?:\/\//i.test(url)) return;
  if (openExternal) openExternal(url);
  else waitingUrl = url;
});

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
  const ai = new AiService();
  const translate = new TranslateService(join(app.getPath('userData'), 'translate-models'));
  const requests = new PageRequests((contents) => windows.byTab(contents)?.onPromptsChanged());
  const ads = new AdLists({
    bundled: join(app.getAppPath(), 'resources/adblock.json.gz'),
    downloaded: join(app.getPath('userData'), 'adblock.json.gz'),
    directory: join(app.getPath('userData'), 'ad-blocker'),
    repository: configuredRepository() ?? ''
  });
  const sessions = new SessionManager((session) => allowScreenShare(session, {
    requests,
    contentsOf: (frame) => {
      const contents = frame && webContents.fromFrame(frame);
      return contents && windows.byTab(contents) ? contents : null;
    },
    notify: (contents, message) => windows.byTab(contents)?.notify(message),
    onShared: (contents) => {
      const tab = windows.byTab(contents)?.tabs.all.find((t) => t.contents === contents);
      if (tab) tab.keepAwake = true;
    }
  }));
  app.on('login', (event, contents, { url }, { isProxy, host }, callback) => {
    if (!contents || !windows.byTab(contents)) return;
    event.preventDefault();
    void requests.ask(contents, { kind: 'login', host, proxy: isProxy, secure: isProxy || url.startsWith('https:') }).then((answer) => {
      if (answer && 'username' in answer) callback(answer.username, answer.password);
      else callback();
    });
  });
  const permissions = new PermissionManager({
    onPromptsChanged: (contents) => windows.byTab(contents)?.onPromptsChanged(),
    onRefused: (contents, message) => windows.byTab(contents)?.notify(message)
  });
  const passwords = new PasswordManager({
    onChanged: (contents) => windows.byTab(contents)?.push(),
    onSaved: () => windows.libraryChanged('passwords')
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
  }, {
    fill: importForEmail,
    ask: (id, email) => void offerBookmarks(windows.of(profiles.get(id)).at(-1), email)
  });
  const updater = new Updater({
    onChanged: () => windows.pushAll(),
    onReady: (version, way) => windows.announceUpdate(version, way),
    allowed: () => windows.mayCheckUpdates,
    profiles: () => windows.openProfiles,
    confirm: async () => {
      const losses = [windows.hasPrivate && 'Các tab trong cửa sổ riêng tư sẽ mất.', windows.isDownloading && 'File đang tải sẽ bị ngắt.'].filter(Boolean);
      if (!losses.length) return true;
      const { response } = await dialog.showMessageBox({
        type: 'question', message: 'Mở lại WebCRM để cập nhật ngay?', detail: `${losses.join(' ')} Nếu để sau, bản mới tự cài rồi mở lên khi bạn đóng ứng dụng.`, buttons: ['Mở lại ngay', 'Để sau'], defaultId: 1, cancelId: 1
      });
      return response === 0;
    }
  });
  windows = new WindowManager(sessions, profiles, permissions, join(app.getAppPath(), 'build/icon.png'), () => updater.state, (id) => {
    sync.changed(id);
    icons.schedule();
  }, media, safety, ai, passwords, translate, new SecureDns(), requests, ads, () => updater.stay());
  let closed = false;
  app.on('will-quit', () => {
    updater.finish();
    sync.closeAll();
    icons.closeAll();
    profiles.close();
    closed = true;
    openExternal = null;
    // Từ đây tới lúc tiến trình dừng hẳn (máy bận thì vài giây) dữ liệu đã lưu xong và không đọc được nữa. Việc nền nào còn sót
    // mà hỏng thì chỉ ghi lại: hộp báo lỗi của Electron lúc này chỉ làm người dùng lo và giữ ứng dụng lại.
    process.on('uncaughtException', (error) => console.error('[webcrm] Lỗi sau khi đã đóng dữ liệu:', error));
  });
  app.on('browser-window-focus', () => {
    if (closed) return;
    sync.refresh();
    icons.schedule();
  });

  registerIpc(windows, updater, sync, media, ai, passwords, translate, ads);
  installApplicationMenu((action) => windows.runShortcut(action));
  // Đợi tiện ích nạp xong để chúng kịp chặn quảng cáo ở các tab được mở lại, nhưng không để một tiện ích lỗi giữ cửa sổ quá lâu.
  const first = profiles.last();
  await Promise.race([Promise.all([first.adblock.ready, first.extensions?.ready]), new Promise((done) => setTimeout(done, 4000))]);
  const filledFrom = autoFill(first.store, profiles.list().length);
  const { updatedTo, reopen } = updater.begin();
  for (const { id } of profiles.list()) if (reopen.includes(id) && id !== first.id) windows.openProfile(profiles.get(id), true);
  windows.openProfile(first, reopen.includes(first.id));
  if (updatedTo) windows.of(first).at(-1)?.notify(`Đã cập nhật WebCRM lên bản ${updatedTo}.`, { update: 'view' });
  if (filledFrom.length) windows.of(first).at(-1)?.notify(`Đã tự lấy dấu trang từ ${filledFrom.join(', ')}.`);
  if (profiles.restored) windows.of(first).at(-1)?.notify(profiles.restored);
  openExternal = (url) => windows.openExternal(url);
  if (waitingUrl) openExternal(waitingUrl);
  updater.start();
  safety.start();
  ads.start();
  if (profiles.problem) {
    void dialog.showMessageBox({ type: 'warning', message: 'Có vấn đề với dữ liệu WebCRM', detail: profiles.problem });
  }

  app.on('second-instance', (_e, argv) => {
    if (closed) return;
    const url = urlFromArguments(argv);
    if (url) windows.openExternal(url);
    else windows.showLast();
  });
  app.on('activate', () => {
    if (!closed && windows.count === 0) windows.showLast();
  });
  // WindowManager tự quyết định khi nào thoát; giữ ứng dụng sống trên macOS.
  app.on('window-all-closed', () => undefined);
  // Trên Mac ứng dụng vẫn chạy khi không còn cửa sổ nào: đó là lúc thay bản mới mà không làm phiền ai.
  let emptySince = 0;
  const idleCheck = setInterval(() => {
    if (windows.count > 0 || windows.isDownloading || !updater.installsOnQuit) emptySince = 0;
    else if (!emptySince) emptySince = Date.now();
    else if (Date.now() - emptySince > 60_000) updater.installUnattended();
  }, 15_000).unref();
  app.once('will-quit', () => clearInterval(idleCheck));
}

if (app.requestSingleInstanceLock()) void app.whenReady().then(start);
else app.quit();
