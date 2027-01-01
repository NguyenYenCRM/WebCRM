import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { CHANNELS, COMMANDS, TAB_COMMANDS } from '../../../shared/ipc';
import type { BrowserWindowController } from '../browser-window';
import { registerAiIpc } from './ai';
import { registerAdBlockIpc } from './adblock';
import { registerBackupIpc } from './backup';
import { registerExtensionsIpc } from './extensions';
import { registerLibraryIpc, type Handle } from './library';
import { registerMediaIpc } from './media';
import { registerNewsIpc } from './news';
import { registerPasswordsIpc } from './passwords';
import { registerPrivacyIpc } from './privacy';
import { registerSettingsIpc } from './settings';
import { registerSyncIpc } from './sync';
import { registerTranslateIpc } from './translate';
import { registerToolsIpc } from './tools';
import { registerUpdateIpc } from './update';
import { suggest } from '../suggestions';
import type { AdLists } from '../adblock/ad-lists';
import type { SyncManager } from '../sync-manager';
import type { AiService } from '../ai/service';
import type { MediaService } from '../media/media-service';
import type { PasswordManager } from '../passwords/password-manager';
import type { TranslateService } from '../translate/translate-service';
import type { Updater } from '../updater';
import type { WindowManager } from '../window-manager';
import { asBoolean, asEngineInput, asInsets, asInteger, asOneOf, asString } from './validate';

const ID_LENGTH = 64;
const INPUT_LENGTH = 8192;

/** Chỉ khung chính của giao diện webcrm://ui trong một cửa sổ đang mở mới được gọi IPC. */
function authorize(event: IpcMainInvokeEvent, windows: WindowManager): BrowserWindowController {
  const frame = event.senderFrame;
  const controller = windows.byUi(event.sender);
  if (!controller || !frame || frame !== event.sender.mainFrame || !frame.url.startsWith('webcrm://ui/')) {
    throw new Error('IPC bị từ chối');
  }
  return controller;
}

export function registerIpc(windows: WindowManager, updater: Updater, sync: SyncManager, media: MediaService, ai: AiService, passwords: PasswordManager, translate: TranslateService, ads: AdLists): void {
  const handle: Handle = (channel, run) => {
    ipcMain.handle(channel, (event, ...args: unknown[]) => run(authorize(event, windows), ...args));
  };

  registerLibraryIpc(handle);
  registerPrivacyIpc(handle, sync);
  registerPasswordsIpc(handle, passwords);
  registerSettingsIpc(handle);
  registerNewsIpc(handle);
  registerSyncIpc(handle, sync);
  registerExtensionsIpc(handle);
  registerUpdateIpc(handle, updater);
  registerMediaIpc(handle, media);
  registerAiIpc(handle, ai);
  registerTranslateIpc(handle, translate);
  registerToolsIpc(handle);
  registerBackupIpc(handle);
  registerAdBlockIpc(handle, ads);
  handle(CHANNELS.getState, (c) => c.state());
  handle(CHANNELS.command, (c, name) => c.command(asOneOf(name, COMMANDS)));
  handle(CHANNELS.tabCommand, (c, name, id) => c.tabCommand(asOneOf(name, TAB_COMMANDS), asString(id, ID_LENGTH)));
  handle(CHANNELS.moveTab, (c, id, index) => {
    const tab = c.tabs.get(asString(id, ID_LENGTH));
    if (tab) c.tabs.move(tab, asInteger(index, 0, 10_000));
  });
  handle(CHANNELS.navigate, (c, input, newTab) => c.navigate(asString(input, INPUT_LENGTH), asBoolean(newTab ?? false)));
  handle(CHANNELS.suggest, (c, input, online) => suggest(asString(input, INPUT_LENGTH), c.profile, c.session, asBoolean(online ?? true)));
  handle(CHANNELS.setInsets, (c, insets) => c.setInsets(asInsets(insets)));
  handle(CHANNELS.setOverlay, (c, open) => c.setOverlay(asBoolean(open)));
  handle(CHANNELS.dismissNotice, (c, id) => c.dismissNotice(asString(id, ID_LENGTH)));
  handle(CHANNELS.openPopup, (c, id) => c.openBlockedPopup(asString(id, ID_LENGTH)));

  handle(CHANNELS.enginesList, (c) => c.profile.data.listEngines());
  handle(CHANNELS.enginesSetDefault, (c, id) => {
    c.profile.data.setDefaultEngine(asString(id, ID_LENGTH));
    return c.profile.data.listEngines();
  });
  handle(CHANNELS.enginesSave, (c, input) => {
    c.profile.data.saveEngine(asEngineInput(input));
    return c.profile.data.listEngines();
  });
  handle(CHANNELS.enginesRemove, (c, id) => {
    c.profile.data.removeEngine(asString(id, ID_LENGTH));
    return c.profile.data.listEngines();
  });
}
