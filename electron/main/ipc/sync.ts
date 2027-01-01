import { dialog } from 'electron';
import { PROVIDERS, SYNC_CHANNELS as C } from '../../../shared/sync/api';
import type { BrowserWindowController } from '../browser-window';
import { askOwner } from '../library-actions';
import { filledFor } from '../tools/import-browsers';
import type { ChoosePlace, ProfileSync, SyncManager } from '../sync-manager';
import type { Handle } from './library';
import { asOneOf, asString } from './validate';

const EMAIL = 320;
const PASSWORD = 200;
const CODE = 40;

export function registerSyncIpc(handle: Handle, manager: SyncManager): void {
  /** Cửa sổ riêng tư xem được trạng thái nhưng không đăng nhập hay đổi gì. */
  const editable = (c: BrowserWindowController): ProfileSync => {
    if (c.profile.isPrivate) throw new Error('Hãy đăng nhập từ cửa sổ thường.');
    return manager.of(c.profile.id);
  };
  const choosePlace = (c: BrowserWindowController): ChoosePlace => async ({ email, account, taken }) => {
    if (!taken) {
      const count = c.profile.store.bookmarks.count();
      const owner = count === 0 || filledFor(c.profile.store, email) ? 'mine' : await askOwner(c.window, email, count);
      if (owner === null) return null;
      if (owner === 'mine') return manager.of(c.profile.id);
    }
    const id = c.profiles.ownedBy(account) ?? c.profiles.create(email.split('@')[0]!.slice(0, 60) || email.slice(0, 60), 'user').id;
    c.openProfile(id);
    return manager.of(id);
  };

  handle(C.state, (c) => manager.of(c.profile.id).state());
  handle(C.signIn, (c, email, password) => editable(c).signIn(asString(email, EMAIL).trim(), asString(password, PASSWORD), choosePlace(c)));
  handle(C.methods, (c) => editable(c).methods());
  handle(C.signInWith, (c, provider) => editable(c).signInWith(asOneOf(provider, PROVIDERS), choosePlace(c)));
  handle(C.cancelSignIn, (c) => editable(c).cancelSignIn());
  handle(C.sendCode, (c, email) => editable(c).sendCode(asString(email, EMAIL).trim()));
  handle(C.signInWithCode, (c, email, code) => editable(c).signInWithCode(asString(email, EMAIL).trim(), asString(code, CODE).replace(/\s/g, ''), choosePlace(c)));
  handle(C.signOut, (c) => editable(c).signOut());
  handle(C.choosePhoto, async (c) => {
    const sync = editable(c);
    const { canceled, filePaths } = await dialog.showOpenDialog(c.window, { properties: ['openFile'], filters: [{ name: 'Ảnh', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (!canceled && filePaths[0]) await sync.setPhoto(filePaths[0]);
  });
  handle(C.resetPhoto, (c) => editable(c).setPhoto(null));
  handle(C.now, (c) => editable(c).run());
  handle(C.setServer, (c, url, key) => editable(c).setServer(asString(url, 2000), asString(key, 4000)));
}
