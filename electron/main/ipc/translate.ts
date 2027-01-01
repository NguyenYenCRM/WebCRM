import { SOURCES, TRANSLATE_CHANNELS as C } from '../../../shared/translate';
import type { BrowserWindowController } from '../browser-window';
import type { TranslateService } from '../translate/translate-service';
import type { Handle } from './library';
import { asBoolean, asOneOf } from './validate';

export function registerTranslateIpc(handle: Handle, translate: TranslateService): void {
  const page = (c: BrowserWindowController) => {
    const tab = c.tabs.activeTab;
    if (!tab || tab.destroyed || !c.hasWebsite) throw new Error('Trang này không dịch được.');
    return tab.contents;
  };
  // Không đợi dịch xong: tiến độ tới giao diện qua trạng thái cửa sổ.
  handle(C.start, (c, source) => void translate.start(page(c), asOneOf(source, SOURCES)));
  handle(C.restore, (c) => translate.restore(page(c)));
  handle(C.bar, (c, show) => translate.showBar(page(c), asBoolean(show)));
  handle(C.installed, () => translate.models.size());
  handle(C.clear, () => translate.clear());
}
