import type { BaseWindow, WebContents } from 'electron';
import type { BrowserWindowController } from '../browser-window';
import type { ProfileContext } from '../data-port';
import { confirm } from '../library-actions';
import type { Tab } from '../tab';
import type { WindowManager } from '../window-manager';
import type { ExtensionBrowser } from './host';
import { permissionTexts } from './manager';

/** Nối tiện ích của một hồ sơ với các cửa sổ thường của đúng hồ sơ đó. Cửa sổ riêng tư là hồ sơ khác nên không lọt vào. */
export function extensionBrowser(manager: () => WindowManager | undefined, profile: () => ProfileContext): ExtensionBrowser {
  // Tiện ích được nạp trước khi có cửa sổ đầu tiên.
  const windows = (): BrowserWindowController[] => manager()?.of(profile()) ?? [];
  const find = (contents: WebContents): { controller: BrowserWindowController; tab: Tab } | null => {
    for (const controller of windows()) {
      const tab = controller.tabs.all.find((t) => t.contents === contents);
      if (tab) return { controller, tab };
    }
    return null;
  };
  const current = (): BrowserWindowController | undefined => windows().find((w) => w.window.isFocused()) ?? windows().at(-1);

  return {
    tabs: () => windows().flatMap((w) => w.tabs.all.filter((t) => !t.destroyed).map((tab, index) => ({
      contents: tab.contents, window: w.window as BaseWindow, active: tab === w.tabs.activeTab, pinned: tab.pinned, index
    }))),
    openTab(url, active, windowId) {
      const controller = windows().find((w) => w.window.id === windowId) ?? current() ?? manager()?.open(profile());
      if (!controller) throw new Error('Chưa có cửa sổ nào đang mở');
      const tab = controller.tabs.create({ ...(url ? { target: { url, upgraded: false } } : {}), activate: active });
      return [tab.contents, controller.window];
    },
    openWindow(url) {
      const controller = manager()?.open(profile(), url ? { url } : {});
      if (!controller) throw new Error('Chưa có cửa sổ nào đang mở');
      return controller.window;
    },
    activate(contents) {
      const found = find(contents);
      if (found && found.controller.tabs.activeTab !== found.tab) found.controller.tabs.activate(found.tab);
    },
    close(contents) {
      const found = find(contents);
      if (found) found.controller.tabs.close(found.tab);
    },
    closeWindow: (window) => window.isDestroyed() || window.close(),
    askPermissions(name, permissions) {
      const controller = current();
      const texts = permissionTexts(permissions);
      const detail = `Tiện ích sẽ có thể:\n${(texts.length ? texts : permissions).map((t) => `• ${t}`).join('\n')}`;
      return controller ? confirm(controller.window, `"${name}" muốn thêm quyền`, detail, 'Cho phép') : Promise.resolve(false);
    },
    buttonsChanged: () => windows().forEach((w) => w.push()),
    listChanged: () => manager()?.libraryChanged('extensions')
  };
}
