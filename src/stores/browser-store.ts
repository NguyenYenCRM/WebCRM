import { applyAppearance } from './appearance';
import { create } from 'zustand';
import { NO_MEDIA } from '../../shared/media';
import { NO_PASSWORDS } from '../../shared/passwords';
import { DEFAULT_PREFERENCES } from '../../shared/settings';
import { NO_TRANSLATION } from '../../shared/translate';
import { NO_EXTENSIONS } from '../../shared/extensions';
import type { TabState, WindowState } from '../../shared/types';

const EMPTY: WindowState = {
  tabs: [], activeTabId: null, groups: [], split: null, request: null, canRestoreTab: false, maximized: false, fullscreen: false, isPrivate: false,
  profile: { id: '', name: '', avatar: 'user' }, permissionPrompt: null, passwords: NO_PASSWORDS, notices: [],
  bookmarkId: null, prefs: DEFAULT_PREFERENCES,
  update: { status: 'off', version: null, notes: '', progress: 0, way: null, file: null, error: null }, downloading: { count: 0, progress: null }, media: NO_MEDIA, translation: NO_TRANSLATION, extensions: NO_EXTENSIONS
};

/** Bản sao chỉ đọc của trạng thái cửa sổ; tiến trình main là nguồn sự thật duy nhất. */
export const useBrowserStore = create<WindowState>(() => EMPTY);

function apply(state: WindowState): void {
  // Cửa sổ riêng tư luôn dùng giao diện tối có sắc tím, để không nhầm với cửa sổ thường.
  document.documentElement.toggleAttribute('data-private', state.isPrivate);
  applyAppearance(state.prefs);
  useBrowserStore.setState(state);
}

export function connectBrowserStore(): () => void {
  let received = false;
  const stop = window.webcrm.onState((state) => {
    received = true;
    apply(state);
  });
  void window.webcrm.getState().then((state) => {
    if (!received) apply(state);
  });
  return stop;
}

export function useActiveTab(): TabState | undefined {
  return useBrowserStore((s) => s.tabs.find((t) => t.id === s.activeTabId));
}
