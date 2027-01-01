import { AVATARS, DATA_KINDS, DECISIONS, PRIVACY_CHANNELS as C, SITE_PERMISSIONS } from '../../../shared/privacy';
import { HISTORY_RANGES } from '../../../shared/library';
import { clearBrowsingData, clearSite, confirm } from '../library-actions';
import { popupProfileMenu } from '../menu';
import { webOrigin } from '../permission-manager';
import type { SyncManager } from '../sync-manager';
import type { Handle } from './library';
import { asOneOf, asString, InvalidPayload } from './validate';

const ID = 64;
const NAME = 100;

export function registerPrivacyIpc(handle: Handle, sync: SyncManager): void {
  handle(C.profilesList, (c) => c.profiles.list());
  handle(C.profilesOpen, (c, id) => c.openProfile(asString(id, ID)));
  handle(C.profilesCreate, (c, name, avatar) => {
    c.openProfile(c.profiles.create(asString(name, NAME), asOneOf(avatar, AVATARS)).id);
  });
  handle(C.profilesUpdate, (c, id, name, avatar) => {
    c.profiles.update(asString(id, ID), asString(name, NAME), asOneOf(avatar, AVATARS));
    c.sharedChanged();
  });
  handle(C.profilesRemove, async (c, value) => {
    const profile = c.profiles.list().find((p) => p.id === asString(value, ID));
    if (!profile) return false;
    const detail = 'Dấu trang, lịch sử, mật khẩu đã lưu, cookie và các tab của hồ sơ này bị xóa vĩnh viễn. File đã tải xuống vẫn còn trên máy.';
    if (!(await confirm(c.window, `Xóa hồ sơ "${profile.name}"?`, detail, 'Xóa hồ sơ'))) return false;
    await c.removeProfile(profile.id);
    return true;
  });
  handle(C.profilesMenu, (c) => popupProfileMenu(c, sync.of(c.profile.id).state().email));

  handle(C.permissionAnswer, (c, id, answer) => {
    c.answerPermission(asString(id, ID), asOneOf(answer, ['allow', 'deny', 'dismiss'] as const));
  });
  handle(C.permissionSite, (c) => {
    const origin = c.currentOrigin();
    if (!origin) return null;
    return SITE_PERMISSIONS.map((permission) => ({ origin, permission, decision: c.profile.store.permissions.get(origin, permission) }));
  });
  handle(C.permissionList, (c) =>
    c.profile.store.permissions.list().flatMap(({ origin, permission, decision }) =>
      SITE_PERMISSIONS.filter((p) => p === permission).map((p) => ({ origin, permission: p, decision }))
    )
  );
  handle(C.permissionSet, (c, value, permission, decision) => {
    const origin = webOrigin(asString(value, 2000));
    if (!origin) throw new InvalidPayload('Website không hợp lệ');
    c.profile.store.permissions.set(origin, asOneOf(permission, SITE_PERMISSIONS), asOneOf(decision, DECISIONS));
  });

  handle(C.clearData, async (c, kinds, range) => {
    if (!Array.isArray(kinds) || kinds.length > DATA_KINDS.length) throw new InvalidPayload('Dữ liệu không hợp lệ');
    const chosen = kinds.map((k) => asOneOf(k, DATA_KINDS));
    const period = asOneOf(range, HISTORY_RANGES);
    await clearBrowsingData(c.profile, c.session, chosen, period);
    if (chosen.includes('cookies')) {
      await c.profile.extensions?.reload();
      await c.profile.adblock.reapply(c.profile.prefs.all());
    }
    if (chosen.includes('history') && period === 'all') {
      c.profiles.forgetZoomLater(c.profile);
      c.forgetOpenHistory();
    }
    for (const topic of ['history', 'downloads', 'passwords'] as const) c.libraryChanged(topic);
  });
  handle(C.clearSite, async (c) => {
    const origin = c.currentOrigin();
    if (!origin) return false;
    const detail = 'Bạn có thể bị đăng xuất khỏi trang này.';
    if (!(await confirm(c.window, `Xóa cookie và dữ liệu của ${new URL(origin).host}?`, detail, 'Xóa'))) return false;
    await clearSite(c.session, origin);
    c.command('reload');
    return true;
  });
}
