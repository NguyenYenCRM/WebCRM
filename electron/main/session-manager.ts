import { join } from 'node:path';
import { app, session, type Session } from 'electron';
import { IDENTIFY_HOST, withOwnName } from '../../shared/identity';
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
  }

  /**
   * Phiên riêng tư: gửi tín hiệu "không theo dõi" và xưng tên WebCRM ở trang đăng nhập Google. Hồ sơ thường làm việc này bằng tiện ích
   * chặn quảng cáo kèm sẵn, vì chỉ một bộ nghe webRequest ở đó là Electron bỏ qua webRequest và declarativeNetRequest của mọi tiện ích.
   */
  setPrivateHeaders(ses: Session, doNotTrack: boolean): void {
    ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, ({ url, requestHeaders }, callback) => {
      const headers: Record<string, string> = { ...requestHeaders, ...(doNotTrack ? { DNT: '1', 'Sec-GPC': '1' } : {}) };
      if (new URL(url).hostname === IDENTIFY_HOST) headers['User-Agent'] = withOwnName(ses.getUserAgent());
      callback({ requestHeaders: headers });
    });
  }

  /**
   * Electron 32 sập khi session.fetch chạy trên session có tiện ích lọc mạng (yêu cầu không gắn với trang nào).
   * Ở đó, các yêu cầu riêng của WebCRM đi qua một session trống, không cookie, tới khi ứng dụng được mở lại.
   */
  guardFetch(ses: Session): void {
    if ('extensions' in ses) return;
    const plain = session.fromPartition('webcrm-plain');
    plain.setUserAgent((ses as Session).getUserAgent());
    (ses as Session).fetch = (input, init) => plain.fetch(input, init);
  }
}
