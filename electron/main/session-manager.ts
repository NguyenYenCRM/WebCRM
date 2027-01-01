import { join } from 'node:path';
import { app, session, type Session } from 'electron';
import type { Preferences } from '../../shared/settings';
import { servePlaceholders, serveUi } from './protocol';

/** Phần nhận ra ô đăng nhập, chạy cạnh mỗi website trong thế giới riêng mà mã của trang không chạm tới được. */
function addPagePreload(ses: Session): void {
  const filePath = join(__dirname, '../preload/page.js');
  if ('registerPreloadScript' in ses) ses.registerPreloadScript({ type: 'frame', filePath });
  // Electron 32 chỉ có một danh sách chung; ExtensionHost thêm file của mình vào sau.
  else (ses as unknown as { setPreloads(paths: string[]): void }).setPreloads([filePath]);
}

/** Tạo và cấu hình Electron Session cho giao diện, cho từng hồ sơ và cho phiên riêng tư. */
export class SessionManager {
  private configured = new WeakSet<Session>();
  private uiSession: Session | null = null;
  /** Hồ sơ có tiện ích cần lọc mạng. */
  private filtering = new WeakSet<Session>();
  private doNotTrack = new WeakSet<Session>();
  /** Session đang có bộ nghe tiêu đề của WebCRM. */
  private listening = new WeakSet<Session>();

  constructor(private onProfileSession: (session: Session) => void) {}

  /** Session riêng, trong bộ nhớ, chỉ dành cho giao diện điều khiển. */
  getUiSession(): Session {
    if (!this.uiSession) {
      this.uiSession = session.fromPartition('webcrm-ui');
      serveUi(this.uiSession);
      this.uiSession.setPermissionRequestHandler((_c, _p, callback) => callback(false));
      this.uiSession.setPermissionCheckHandler(() => false);
    }
    return this.uiSession;
  }

  getProfileSession(partition: string): Session {
    const ses = session.fromPartition(partition);
    if (!this.configured.has(ses)) {
      this.configured.add(ses);
      servePlaceholders(ses);
      addPagePreload(ses);
      this.onProfileSession(ses);
      // Nhiều website từ chối phục vụ khi thấy "Electron/x" trong User-Agent.
      const appToken = new RegExp(` (?:Electron|${app.getName()})/\\S+`, 'gi');
      ses.setUserAgent(ses.getUserAgent().replace(appToken, ''));
    }
    return ses;
  }

  /** Áp dụng những cài đặt nằm ở tầng mạng của hồ sơ. */
  applyPreferences(ses: Session, prefs: Preferences): void {
    const chosen = prefs['general.languages'];
    const system = app.getPreferredSystemLanguages().filter((l) => /^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(l));
    const languages = chosen === 'system' ? system : [...new Set([chosen, ...system, 'en'])];
    ses.setUserAgent(ses.getUserAgent(), languages.join(',') || 'en-US,en');
    if (prefs['privacy.doNotTrack']) this.doNotTrack.add(ses);
    else this.doNotTrack.delete(ses);
    this.updateHeaders(ses);
  }

  /**
   * Electron bỏ qua webRequest và declarativeNetRequest của mọi tiện ích khi ứng dụng có dù chỉ một bộ nghe
   * webRequest trên cùng session. Vì vậy khi có tiện ích loại này, WebCRM gỡ hết bộ nghe của mình.
   */
  setExtensionFiltering(ses: Session, on: boolean): void {
    if (on) {
      this.filtering.add(ses);
      this.guardFetch(ses);
    }
    else this.filtering.delete(ses);
    this.updateHeaders(ses);
  }

  /**
   * Electron 32 sập khi session.fetch chạy trên session có tiện ích lọc mạng (yêu cầu không gắn với trang nào).
   * Ở đó, các yêu cầu riêng của WebCRM đi qua một session trống, không cookie, tới khi ứng dụng được mở lại.
   */
  private guardFetch(ses: Session): void {
    if ('extensions' in ses) return;
    const plain = session.fromPartition('webcrm-plain');
    plain.setUserAgent((ses as Session).getUserAgent());
    (ses as Session).fetch = (input, init) => plain.fetch(input, init);
  }

  private updateHeaders(ses: Session): void {
    const wanted = this.doNotTrack.has(ses) && !this.filtering.has(ses);
    if (wanted === this.listening.has(ses)) return;
    if (!wanted) {
      this.listening.delete(ses);
      return ses.webRequest.onBeforeSendHeaders(null);
    }
    this.listening.add(ses);
    ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, ({ requestHeaders }, callback) => {
      callback({ requestHeaders: { ...requestHeaders, DNT: '1', 'Sec-GPC': '1' } });
    });
  }
}
