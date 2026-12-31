import { SYNC_CHANNELS as C } from '../../../shared/sync/api';
import type { BrowserWindowController } from '../browser-window';
import { confirm } from '../library-actions';
import type { ProfileSync, SyncManager } from '../sync-manager';
import type { Handle } from './library';
import { asString } from './validate';

const EMAIL = 320;
const PASSWORD = 200;

export function registerSyncIpc(handle: Handle, manager: SyncManager): void {
  /** Cửa sổ riêng tư xem được trạng thái nhưng không đăng nhập hay đổi gì. */
  const editable = (c: BrowserWindowController): ProfileSync => {
    if (c.profile.isPrivate) throw new Error('Hãy đăng nhập từ cửa sổ thường.');
    return manager.of(c.profile.id);
  };
  const mayMerge = (c: BrowserWindowController) => (email: string): Promise<boolean> =>
    confirm(c.window, `Gộp dấu trang của hồ sơ này vào ${email}?`,
      'Hồ sơ này từng đồng bộ với một tài khoản khác. Nếu tiếp tục, dấu trang đang có trên máy sẽ được đưa vào tài khoản mới. Muốn giữ riêng, hãy bấm Hủy rồi tạo một hồ sơ mới.', 'Gộp');

  handle(C.state, (c) => manager.of(c.profile.id).state());
  handle(C.signIn, (c, email, password) => editable(c).signIn(asString(email, EMAIL).trim(), asString(password, PASSWORD), mayMerge(c)));
  handle(C.signUp, (c, email, password) => editable(c).signUp(asString(email, EMAIL).trim(), asString(password, PASSWORD), mayMerge(c)));
  handle(C.signOut, (c) => editable(c).signOut());
  handle(C.now, (c) => editable(c).run());
  handle(C.setServer, (c, url, key) => editable(c).setServer(asString(url, 2000), asString(key, 4000)));
}
