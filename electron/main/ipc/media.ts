import { MEDIA_CHANNELS as C } from '../../../shared/media';
import type { BrowserWindowController } from '../browser-window';
import type { MediaService } from '../media/media-service';
import type { Handle } from './library';
import { asString } from './validate';

export function registerMediaIpc(handle: Handle, media: MediaService): void {
  const context = (c: BrowserWindowController) => {
    const tab = c.tabs.activeTab;
    if (!tab || tab.destroyed || !c.hasWebsite) throw new Error('Trang này không có video.');
    return { contents: tab.contents, profile: c.profile, window: c.window };
  };
  handle(C.list, (c) => media.list(context(c)));
  handle(C.analyze, (c) => media.analyze(context(c)));
  handle(C.install, () => media.tools.install());
  handle(C.download, (c, id) => media.download(context(c), asString(id, 64)));
}
