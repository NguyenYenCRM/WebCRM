import { BACKGROUND_IMAGE, BACKGROUND_IMAGE_MAX, PREFERENCE_KEYS } from '../../../shared/settings';
import { SETTINGS_CHANNELS as C } from '../../../shared/settings-api';
import { listSites, removeSite } from '../site-data';
import type { Handle } from './library';
import { asBoolean, asOneOf, asRecord, asString, InvalidPayload } from './validate';

const IMAGE_KEY = 'newTab.image';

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

  handle(C.sitesList, (c) => listSites(c.session));
  handle(C.sitesRemove, (c, site) => removeSite(c.session, asString(site, 300)));

  handle(C.find, (c, text, value) => {
    const options = asRecord(value);
    c.find(asString(text, 1000), asBoolean(options['forward']), asBoolean(options['fresh']));
  });
  handle(C.findStop, (c) => c.stopFind());
}
