import { app, session, type Session } from 'electron';
import type { Preferences } from '../../shared/settings';
import { servePlaceholders, serveUi } from './protocol';

/** Tạo và cấu hình Electron Session cho giao diện, cho từng hồ sơ và cho phiên riêng tư. */
export class SessionManager {
  private configured = new WeakSet<Session>();
  private uiSession: Session | null = null;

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
    if (!prefs['privacy.doNotTrack']) return ses.webRequest.onBeforeSendHeaders(null);
    ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, ({ requestHeaders }, callback) => {
      callback({ requestHeaders: { ...requestHeaders, DNT: '1', 'Sec-GPC': '1' } });
    });
  }
}
