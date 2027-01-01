import { decisionFor, webOrigin } from '../permission-manager';
import type { BrowserWindowController } from '../browser-window';
import type { Tab } from '../tab';

const CHECK_MS = 60_000;
const PLAYING = `Boolean(document.pictureInPictureElement) || [...document.querySelectorAll('video, audio')].some((m) => !m.paused)`;

/** Video tắt tiếng hoặc đang ở cửa sổ nổi vẫn là đang xem. */
const isPlaying = (tab: Tab): Promise<boolean> =>
  tab.contents.executeJavaScriptInIsolatedWorld(1020, [{ code: PLAYING }]).then(Boolean, () => true);

/** Tab không được cho ngủ: đang phát tiếng, đang gõ dở, có thể đang họp, hoặc đang được xem xét bằng công cụ nhà phát triển. */
export function maySleep(controller: BrowserWindowController, tab: Tab): boolean {
  if (tab.destroyed || tab.asleep || tab.pinned || tab.page || tab.showsError || tab.keepAwake || controller.isShown(tab)) return false;
  const { contents } = tab;
  const origin = webOrigin(tab.currentUrl);
  if (!origin || contents.isCurrentlyAudible() || contents.isLoading() || contents.isDevToolsOpened()) return false;
  const { store, prefs } = controller.profile;
  return !(['camera', 'microphone'] as const).some((p) => decisionFor(store, prefs, origin, p) === 'allow');
}

export function startTabSleeper(windows: () => BrowserWindowController[]): void {
  setInterval(() => {
    for (const controller of windows()) {
      const minutes = Number(controller.profile.prefs.get('tools.sleepTabs'));
      if (!minutes) continue;
      for (const tab of [...controller.tabs.all]) {
        if (Date.now() - tab.seenAt >= minutes * 60_000 && maySleep(controller, tab)) {
          void isPlaying(tab).then((playing) => {
            if (!playing && maySleep(controller, tab)) controller.tabs.sleep(tab);
          });
        }
      }
    }
  }, CHECK_MS).unref();
}
