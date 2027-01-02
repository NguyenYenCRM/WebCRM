import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { ADBLOCK_CHANNELS as ADS } from '../../shared/adblock';
import { CHANNELS, type UiEvent, type WebCrmApi } from '../../shared/ipc';
import { AI_CHANNELS as AI, type AiChat } from '../../shared/ai';
import { AI_SITE_CHANNELS as SITE, type AiSiteState } from '../../shared/ai-sites';
import { BACKUP_CHANNELS as BACKUP } from '../../shared/backup';
import { LIBRARY_CHANNELS as LIB, type LibraryTopic } from '../../shared/library';
import { MEDIA_CHANNELS as MEDIA } from '../../shared/media';
import { EXTENSION_CHANNELS as EXT } from '../../shared/extensions';
import { NEWS_CHANNELS } from '../../shared/news';
import { PASSWORD_CHANNELS as PASS } from '../../shared/passwords';
import { PRIVACY_CHANNELS as PRIV } from '../../shared/privacy';
import { SETTINGS_CHANNELS as SET } from '../../shared/settings-api';
import { SYNC_CHANNELS as SYNC } from '../../shared/sync/api';
import { TRANSLATE_CHANNELS as TRANSLATE } from '../../shared/translate';
import { TOOLS_CHANNELS as TOOL } from '../../shared/tools';
import { UPDATE_CHANNELS as UPD } from '../../shared/update-api';
import type { Platform, WindowState } from '../../shared/types';

/** Đăng ký nghe mà không để lộ đối tượng event của Electron cho renderer. */
function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: T): void => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => void ipcRenderer.removeListener(channel, wrapped);
}

const api: WebCrmApi = {
  platform: process.platform as Platform,
  getState: () => ipcRenderer.invoke(CHANNELS.getState),
  command: (name) => ipcRenderer.invoke(CHANNELS.command, name),
  tabCommand: (name, tabId) => ipcRenderer.invoke(CHANNELS.tabCommand, name, tabId),
  moveTab: (tabId, index) => ipcRenderer.invoke(CHANNELS.moveTab, tabId, index),
  navigate: (input, newTab = false) => ipcRenderer.invoke(CHANNELS.navigate, input, newTab),
  suggest: (input, online = true) => ipcRenderer.invoke(CHANNELS.suggest, input, online),
  setInsets: (insets) => ipcRenderer.invoke(CHANNELS.setInsets, insets),
  setOverlay: (open) => ipcRenderer.invoke(CHANNELS.setOverlay, open),
  dismissNotice: (id) => ipcRenderer.invoke(CHANNELS.dismissNotice, id),
  openPopup: (noticeId) => ipcRenderer.invoke(CHANNELS.openPopup, noticeId),
  engines: {
    list: () => ipcRenderer.invoke(CHANNELS.enginesList),
    setDefault: (id) => ipcRenderer.invoke(CHANNELS.enginesSetDefault, id),
    save: (input) => ipcRenderer.invoke(CHANNELS.enginesSave, input),
    remove: (id) => ipcRenderer.invoke(CHANNELS.enginesRemove, id)
  },
  bookmarks: {
    tree: () => ipcRenderer.invoke(LIB.bookmarksTree),
    addCurrent: () => ipcRenderer.invoke(LIB.bookmarksToggle),
    addPage: (page, folderId, index) => ipcRenderer.invoke(LIB.bookmarksAddPage, page, folderId, index),
    update: (id, changes) => ipcRenderer.invoke(LIB.bookmarksUpdate, id, changes),
    createFolder: (title, parentId) => ipcRenderer.invoke(LIB.bookmarksFolder, title, parentId),
    renameFolder: (id, title) => ipcRenderer.invoke(LIB.bookmarksRename, id, title),
    remove: (node) => ipcRenderer.invoke(LIB.bookmarksDelete, node),
    move: (node, folderId, index) => ipcRenderer.invoke(LIB.bookmarksMove, node, folderId, index),
    sort: (folderId) => ipcRenderer.invoke(LIB.bookmarksSort, folderId),
    importHtml: () => ipcRenderer.invoke(LIB.bookmarksImport),
    exportHtml: () => ipcRenderer.invoke(LIB.bookmarksExport),
    showMenu: (node, kind) => ipcRenderer.invoke(LIB.bookmarksMenu, node, kind)
  },
  history: {
    list: (query) => ipcRenderer.invoke(LIB.historyList, query),
    remove: (id) => ipcRenderer.invoke(LIB.historyDelete, id),
    removeSite: (host) => ipcRenderer.invoke(LIB.historyDeleteSite, host),
    clear: (range) => ipcRenderer.invoke(LIB.historyClear, range)
  },
  downloads: {
    list: (text) => ipcRenderer.invoke(LIB.downloadsList, text),
    run: (action, id) => ipcRenderer.invoke(LIB.downloadsAction, action, id),
    clearFinished: () => ipcRenderer.invoke(LIB.downloadsClear),
    chooseDirectory: () => ipcRenderer.invoke(LIB.downloadsDirectory),
    setAsk: (ask) => ipcRenderer.invoke(LIB.downloadsAsk, ask)
  },
  profiles: {
    list: () => ipcRenderer.invoke(PRIV.profilesList),
    open: (id) => ipcRenderer.invoke(PRIV.profilesOpen, id),
    create: (name, avatar) => ipcRenderer.invoke(PRIV.profilesCreate, name, avatar),
    update: (id, name, avatar) => ipcRenderer.invoke(PRIV.profilesUpdate, id, name, avatar),
    remove: (id) => ipcRenderer.invoke(PRIV.profilesRemove, id),
    showMenu: () => ipcRenderer.invoke(PRIV.profilesMenu)
  },
  permissions: {
    answer: (promptId, answer) => ipcRenderer.invoke(PRIV.permissionAnswer, promptId, answer),
    currentSite: () => ipcRenderer.invoke(PRIV.permissionSite),
    list: () => ipcRenderer.invoke(PRIV.permissionList),
    set: (origin, permission, decision) => ipcRenderer.invoke(PRIV.permissionSet, origin, permission, decision)
  },
  privacy: {
    clear: (kinds, historyRange) => ipcRenderer.invoke(PRIV.clearData, kinds, historyRange),
    clearCurrentSite: () => ipcRenderer.invoke(PRIV.clearSite)
  },
  settings: {
    set: (key, value) => ipcRenderer.invoke(SET.set, key, value),
    backgroundImage: () => ipcRenderer.invoke(SET.image),
    setBackgroundImage: (image) => ipcRenderer.invoke(SET.setImage, image)
  },
  newTab: {
    data: () => ipcRenderer.invoke(SET.newTab),
    saveShortcut: (id, title, address) => ipcRenderer.invoke(SET.shortcutSave, id, title, address),
    removeShortcut: (id) => ipcRenderer.invoke(SET.shortcutRemove, id),
    reorderShortcuts: (ids) => ipcRenderer.invoke(SET.shortcutReorder, ids),
    removeFavorite: (id) => ipcRenderer.invoke(SET.favoriteRemove, id),
    restoreFavorite: (removed) => ipcRenderer.invoke(SET.favoriteRestore, removed),
    hideRecent: (url, hidden) => ipcRenderer.invoke(SET.recentHide, url, hidden)
  },
  news: {
    list: (fresh) => ipcRenderer.invoke(NEWS_CHANNELS.list, fresh)
  },
  sites: {
    list: () => ipcRenderer.invoke(SET.sitesList),
    remove: (site) => ipcRenderer.invoke(SET.sitesRemove, site)
  },
  find: {
    run: (text, options) => ipcRenderer.invoke(SET.find, text, options),
    stop: () => ipcRenderer.invoke(SET.findStop)
  },
  updates: {
    check: () => ipcRenderer.invoke(UPD.check),
    download: () => ipcRenderer.invoke(UPD.download),
    open: () => ipcRenderer.invoke(UPD.open)
  },
  sync: {
    state: () => ipcRenderer.invoke(SYNC.state),
    signIn: (email, password) => ipcRenderer.invoke(SYNC.signIn, email, password),
    methods: () => ipcRenderer.invoke(SYNC.methods),
    signInWith: (provider) => ipcRenderer.invoke(SYNC.signInWith, provider),
    cancelSignIn: () => ipcRenderer.invoke(SYNC.cancelSignIn),
    sendCode: (email) => ipcRenderer.invoke(SYNC.sendCode, email),
    signInWithCode: (email, code) => ipcRenderer.invoke(SYNC.signInWithCode, email, code),
    signOut: () => ipcRenderer.invoke(SYNC.signOut),
    choosePhoto: () => ipcRenderer.invoke(SYNC.choosePhoto),
    resetPhoto: () => ipcRenderer.invoke(SYNC.resetPhoto),
    now: () => ipcRenderer.invoke(SYNC.now),
    setServer: (url, key) => ipcRenderer.invoke(SYNC.setServer, url, key)
  },
  media: {
    list: () => ipcRenderer.invoke(MEDIA.list),
    analyze: () => ipcRenderer.invoke(MEDIA.analyze),
    install: () => ipcRenderer.invoke(MEDIA.install),
    download: (optionId) => ipcRenderer.invoke(MEDIA.download, optionId)
  },
  translation: {
    start: (source) => ipcRenderer.invoke(TRANSLATE.start, source),
    restore: () => ipcRenderer.invoke(TRANSLATE.restore),
    showBar: (show) => ipcRenderer.invoke(TRANSLATE.bar, show),
    installed: () => ipcRenderer.invoke(TRANSLATE.installed),
    clearInstalled: () => ipcRenderer.invoke(TRANSLATE.clear)
  },
  adblock: {
    count: () => ipcRenderer.invoke(ADS.count),
    setSite: (on) => ipcRenderer.invoke(ADS.setSite, on),
    info: () => ipcRenderer.invoke(ADS.info)
  },
  extensions: {
    list: () => ipcRenderer.invoke(EXT.list),
    prepare: (source, address = '') => ipcRenderer.invoke(EXT.prepare, source, address),
    confirm: (token) => ipcRenderer.invoke(EXT.confirm, token),
    cancel: (token) => ipcRenderer.invoke(EXT.cancel, token),
    setEnabled: (id, enabled) => ipcRenderer.invoke(EXT.enable, id, enabled),
    setPinned: (id, pinned) => ipcRenderer.invoke(EXT.pin, id, pinned),
    remove: (id) => ipcRenderer.invoke(EXT.remove, id),
    openOptions: (id) => ipcRenderer.invoke(EXT.options, id),
    findUpdate: (id) => ipcRenderer.invoke(EXT.update, id),
    activate: (id, anchor) => ipcRenderer.invoke(EXT.activate, id, anchor),
    showMenu: (id, anchor) => ipcRenderer.invoke(EXT.menu, id, anchor)
  },
  ai: {
    settings: () => ipcRenderer.invoke(AI.settings),
    setProvider: (provider) => ipcRenderer.invoke(AI.setProvider, provider),
    setModel: (model) => ipcRenderer.invoke(AI.setModel, model),
    saveKey: (key) => ipcRenderer.invoke(AI.saveKey, key),
    removeKey: () => ipcRenderer.invoke(AI.removeKey),
    models: () => ipcRenderer.invoke(AI.models),
    chat: () => ipcRenderer.invoke(AI.chat),
    ask: (question, withPage) => ipcRenderer.invoke(AI.ask, question, withPage),
    stop: () => ipcRenderer.invoke(AI.stop),
    clear: () => ipcRenderer.invoke(AI.clear),
    dropQuote: () => ipcRenderer.invoke(AI.dropQuote)
  },
  aiSite: {
    state: () => ipcRenderer.invoke(SITE.state),
    choose: (choice) => ipcRenderer.invoke(SITE.choose, choice),
    place: (bounds) => ipcRenderer.invoke(SITE.place, bounds),
    command: (command) => ipcRenderer.invoke(SITE.command, command),
    copy: () => ipcRenderer.invoke(SITE.copy)
  },
  onAiSite: (listener) => subscribe<AiSiteState>(SITE.changed, listener),
  onAiChat: (listener) => subscribe<AiChat>(AI.changed, listener),
  passwords: {
    list: () => ipcRenderer.invoke(PASS.list),
    reveal: (id) => ipcRenderer.invoke(PASS.reveal, id),
    copy: (id) => ipcRenderer.invoke(PASS.copy, id),
    edit: (id) => ipcRenderer.invoke(PASS.edit, id),
    save: (input) => ipcRenderer.invoke(PASS.save, input),
    remove: (id) => ipcRenderer.invoke(PASS.remove, id),
    allowSite: (origin) => ipcRenderer.invoke(PASS.allowSite, origin),
    check: () => ipcRenderer.invoke(PASS.check),
    generate: () => ipcRenderer.invoke(PASS.generate),
    importCsv: () => ipcRenderer.invoke(PASS.importCsv),
    exportCsv: () => ipcRenderer.invoke(PASS.exportCsv),
    answer: (promptId, answer, username) => ipcRenderer.invoke(PASS.answer, promptId, answer, username),
    fill: (id) => ipcRenderer.invoke(PASS.fill, id),
    fillGenerated: () => ipcRenderer.invoke(PASS.fillGenerated),
    closePicker: () => ipcRenderer.invoke(PASS.closePicker)
  },
  groups: {
    update: (id, name, color) => ipcRenderer.invoke(TOOL.groupUpdate, id, name, color),
    toggle: (id) => ipcRenderer.invoke(TOOL.groupToggle, id),
    showMenu: (id) => ipcRenderer.invoke(TOOL.groupMenu, id)
  },
  tools: {
    closedTabs: () => ipcRenderer.invoke(TOOL.closedTabs),
    reopenTab: (id) => ipcRenderer.invoke(TOOL.reopenTab, id),
    reader: () => ipcRenderer.invoke(TOOL.reader),
    readerImage: (block) => ipcRenderer.invoke(TOOL.readerImage, block),
    answer: (requestId, answer) => ipcRenderer.invoke(TOOL.answer, requestId, answer),
    people: () => ipcRenderer.invoke(TOOL.people),
    savePeople: (people) => ipcRenderer.invoke(TOOL.savePeople, people),
    importSources: () => ipcRenderer.invoke(TOOL.importSources),
    importFrom: (id) => ipcRenderer.invoke(TOOL.importFrom, id),
    isDefaultBrowser: () => ipcRenderer.invoke(TOOL.isDefault),
    makeDefaultBrowser: () => ipcRenderer.invoke(TOOL.makeDefault),
    acceleration: () => ipcRenderer.invoke(TOOL.acceleration),
    setAcceleration: (on) => ipcRenderer.invoke(TOOL.setAcceleration, on),
    resetSettings: () => ipcRenderer.invoke(TOOL.reset)
  },
  backup: {
    save: () => ipcRenderer.invoke(BACKUP.save),
    restore: () => ipcRenderer.invoke(BACKUP.restore),
    exportHistory: () => ipcRenderer.invoke(BACKUP.exportHistory)
  },
  onLibraryChanged: (listener) => subscribe<LibraryTopic>(LIB.changed, listener),
  onState: (listener) => subscribe<WindowState>(CHANNELS.stateChanged, listener),
  onUiEvent: (listener) => subscribe<UiEvent>(CHANNELS.uiEvent, listener)
};

contextBridge.exposeInMainWorld('webcrm', api);
