import { randomUUID } from 'node:crypto';
import { systemPreferences, type Session, type WebContents } from 'electron';
import type { ProfileStore } from '../database';
import { PREFERENCE_KEYS, type PreferenceKey } from '../../shared/settings';
import type { PreferenceStore } from './preferences';
import type { Decision, PermissionPrompt, SitePermission } from '../../shared/privacy';

/** Quyền vô hại, cần cho trang web chạy bình thường: cấp mà không hỏi. */
const HARMLESS = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock']);
const DIRECT: Record<string, SitePermission> = {
  geolocation: 'geolocation', notifications: 'notifications', 'clipboard-read': 'clipboard-read', midi: 'midi', midiSysex: 'midi'
};
/** Không hỗ trợ: luôn từ chối, nhưng nói cho người dùng biết. */
const REFUSED: Record<string, string> = {
  openExternal: 'Đã chặn yêu cầu mở một ứng dụng khác.'
};
const MAX_PENDING_PER_TAB = 5;

interface Pending extends PermissionPrompt {
  origin: string;
  contents: WebContents;
  store: ProfileStore;
  settle(allowed: boolean): void;
}

export interface PermissionEvents {
  onPromptsChanged(contents: WebContents): void;
  onRefused(contents: WebContents, message: string): void;
}

/** Đổi yêu cầu của Chromium thành các quyền mà người dùng quản lý; null là không hỗ trợ. */
export function toSitePermissions(permission: string, mediaTypes: readonly string[] = []): SitePermission[] | null {
  if (permission === 'media') {
    const result: SitePermission[] = [];
    if (mediaTypes.includes('video')) result.push('camera');
    if (mediaTypes.includes('audio')) result.push('microphone');
    return result.length ? result : null;
  }
  return DIRECT[permission] ? [DIRECT[permission]] : null;
}

/** Lựa chọn riêng của website, nếu chưa có thì theo cài đặt chung. */
export function decisionFor(store: ProfileStore, prefs: PreferenceStore, origin: string, permission: SitePermission): Decision {
  const own = store.permissions.get(origin, permission);
  if (own !== 'ask') return own;
  if (permission === 'popups') return prefs.get('privacy.blockPopups') ? 'ask' : 'allow';
  const general = `privacy.${permission}`;
  return isPreference(general) && prefs.get(general) === 'deny' ? 'deny' : 'ask';
}
const isPreference = (key: string): key is PreferenceKey => PREFERENCE_KEYS.includes(key as PreferenceKey);

export function webOrigin(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const { protocol, origin } = new URL(url);
  return protocol === 'https:' || protocol === 'http:' ? origin : null;
}

/** macOS còn hỏi riêng cho cả ứng dụng, ngoài quyền theo website. */
async function systemAllows(permissions: SitePermission[]): Promise<boolean> {
  if (process.platform !== 'darwin') return true;
  for (const p of permissions) {
    if ((p === 'camera' || p === 'microphone') && !(await systemPreferences.askForMediaAccess(p))) return false;
  }
  return true;
}

/**
 * Không bao giờ tự cấp quyền nhạy cảm. Quyết định gắn với website ở thanh địa chỉ (khung chính),
 * nên quyền cấp cho một trang không theo khung nhúng của nó sang website khác.
 */
export class PermissionManager {
  private pending: Pending[] = [];

  constructor(private events: PermissionEvents) {}

  attach(session: Session, store: ProfileStore, prefs: PreferenceStore): void {
    session.setPermissionRequestHandler((contents, permission, callback, details) => {
      // Chia sẻ màn hình: WebCRM hỏi và cho chọn màn hình ở tools/screen-share.ts, không có lựa chọn nhớ sẵn.
      // Electron 32 báo yêu cầu này là 'media' không kèm camera hay micrô nào.
      const screen = permission === 'display-capture' || (permission === 'media' && 'mediaTypes' in details && details.mediaTypes?.length === 0);
      if (HARMLESS.has(permission) || screen) return callback(true);
      const wanted = toSitePermissions(permission, 'mediaTypes' in details ? details.mediaTypes : undefined);
      const origin = webOrigin(contents.getURL());
      const embedded = !details.isMainFrame && webOrigin(details.requestingUrl) !== origin;
      if (!wanted || !origin || (embedded && permission === 'notifications')) {
        callback(false);
        const reason = REFUSED[permission];
        if (reason) this.events.onRefused(contents, reason);
        return;
      }
      this.request(contents, store, prefs, origin, wanted).then(
        async (allowed) => callback(allowed && (await systemAllows(wanted))),
        () => callback(false)
      );
    });
    session.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => {
      if (HARMLESS.has(permission)) return true;
      const media = details.mediaType === 'video' || details.mediaType === 'audio' ? [details.mediaType] : [];
      const wanted = toSitePermissions(permission, media);
      try {
        const origin = webOrigin(contents ? contents.getURL() : requestingOrigin);
        // Khung nhúng không được mượn quyền gửi thông báo của trang chứa nó.
        if (permission === 'notifications' && webOrigin(requestingOrigin) !== origin) return false;
        return wanted !== null && origin !== null && wanted.every((p) => store.permissions.get(origin, p) === 'allow');
      } catch {
        return false; // Kho của phiên riêng tư đã đóng.
      }
    });
    session.setDevicePermissionHandler(() => false);
  }

  promptFor(contents: WebContents): PermissionPrompt | null {
    const found = this.pending.find((p) => p.contents === contents);
    return found ? { id: found.id, host: found.host, permissions: found.permissions } : null;
  }

  answer(contents: WebContents, id: string, answer: 'allow' | 'deny' | 'dismiss'): void {
    const prompt = this.pending.find((p) => p.id === id && p.contents === contents);
    if (!prompt) return;
    if (answer !== 'dismiss') for (const p of prompt.permissions) prompt.store.permissions.set(prompt.origin, p, answer);
    this.finish([prompt], answer === 'allow');
  }

  /** Trang đã rời đi hoặc tab đã đóng: không ai còn chờ câu trả lời. */
  cancel(contents: WebContents): void {
    this.finish(this.pending.filter((p) => p.contents === contents), false);
  }

  private async request(contents: WebContents, store: ProfileStore, prefs: PreferenceStore, origin: string, wanted: SitePermission[]): Promise<boolean> {
    const decisions = wanted.map((p) => decisionFor(store, prefs, origin, p));
    if (decisions.includes('deny')) return false;
    const undecided = wanted.filter((_, i) => decisions[i] === 'ask');
    if (undecided.length === 0) return true;
    if (this.pending.filter((p) => p.contents === contents).length >= MAX_PENDING_PER_TAB) return false;
    return new Promise((settle) => {
      this.pending.push({ id: randomUUID(), host: new URL(origin).host, permissions: undecided, origin, contents, store, settle });
      this.events.onPromptsChanged(contents);
    });
  }

  private finish(prompts: Pending[], allowed: boolean): void {
    if (prompts.length === 0) return;
    this.pending = this.pending.filter((p) => !prompts.includes(p));
    for (const p of prompts) p.settle(allowed);
    this.events.onPromptsChanged(prompts[0]!.contents);
  }
}
