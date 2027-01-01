import { BACKGROUND_IMAGE, BACKGROUND_IMAGE_MAX, PREFERENCE_KEYS } from '../../../shared/settings';
import { SETTINGS_CHANNELS as C } from '../../../shared/settings-api';
import { newTabData, removeFavorite, saveShortcut } from '../new-tab-data';
import { listSites, removeSite } from '../site-data';
import type { Handle } from './library';
import { asBoolean, asInteger, asOneOf, asRecord, asString, InvalidPayload } from './validate';

const IMAGE_KEY = 'newTab.image';
const asId = (value: unknown): number => asInteger(value, 1, Number.MAX_SAFE_INTEGER);

export function registerSettingsIpc(handle: Handle): void {
  handle(C.set, async (c, key, value) => {
    c.setPreference(asOneOf(key, PREFERENCE_KEYS), value);
    // Phần lọc mạng đổi sau một nhịp; trả lời khi nó đã có hiệu lực.
    await c.profile.adblock.apply(c.profile.prefs.all());
  });
  handle(C.image, (c) => c.profile.store.settings.get<string | null>(IMAGE_KEY, null));
  handle(C.setImage, (c, value) => {
    const image = asString(value, BACKGROUND_IMAGE_MAX);
    if (!BACKGROUND_IMAGE.test(image)) throw new InvalidPayload('Ảnh nền không hợp lệ.');
    c.profile.store.settings.set(IMAGE_KEY, image);
    c.setPreference('newTab.background', 'image');
    c.libraryChanged('newtab');
  });

  handle(C.newTab, (c) => newTabData(c.profile));
  handle(C.shortcutSave, (c, id, title, address) => {
    saveShortcut(c.profile, id === null ? null : asId(id), asString(title, 200), asString(address, 2000));
    c.libraryChanged('newtab');
  });
  handle(C.shortcutRemove, (c, id) => {
    c.profile.store.shortcuts.delete(asId(id));
    c.libraryChanged('newtab');
  });
  handle(C.shortcutReorder, (c, ids) => {
    if (!Array.isArray(ids) || ids.length > 1000) throw new InvalidPayload('Dữ liệu không hợp lệ');
    c.profile.store.shortcuts.reorder(ids.map(asId));
    c.libraryChanged('newtab');
  });

  handle(C.favoriteRemove, (c, id) => {
    const removed = removeFavorite(c.profile, asId(id));
    c.libraryChanged('bookmarks');
    return removed;
  });
  handle(C.favoriteRestore, (c, value) => {
    const r = asRecord(value);
    c.profile.store.bookmarks.add({
      title: asString(r['title'], 1000), url: asString(r['url'], 100_000),
      faviconUrl: r['icon'] === null ? null : asString(r['icon'], BACKGROUND_IMAGE_MAX),
      folderId: asId(r['folderId']), index: asInteger(r['index'], 0, 1_000_000), createdAt: asInteger(r['createdAt'], 0, Number.MAX_SAFE_INTEGER)
    });
    c.libraryChanged('bookmarks');
  });
  handle(C.recentHide, (c, url, hidden) => {
    c.profile.store.history.hideSite(new URL(asString(url, 100_000)).hostname, asBoolean(hidden));
    c.libraryChanged('newtab');
  });

  handle(C.sitesList, (c) => listSites(c.session));
  handle(C.sitesRemove, (c, site) => removeSite(c.session, asString(site, 300)));

  handle(C.find, (c, text, value) => {
    const options = asRecord(value);
    c.find(asString(text, 1000), asBoolean(options['forward']), asBoolean(options['fresh']));
  });
  handle(C.findStop, (c) => c.stopFind());
}
