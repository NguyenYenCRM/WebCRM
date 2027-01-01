import { create } from 'zustand';
import { Account, SIGNED_OUT, type AccountState } from './account';
import { addBookmark, bookmarksOf, EMPTY, readLibrary, type Library, type Node } from './library';
import { buildSearchUrl, resolveInput } from '../../../shared/address';
import { isNewer, parseRelease, type ReleaseFile } from '../../../shared/update';
import {
  addVisit, BUILTIN_ENGINES, DEFAULT_SETTINGS, hostOf, isWeb, MAX_CLOSED, newId, readHistory, readSaved, renameVisit,
  type Bookmark, type Engine, type HistoryEntry, type Saved, type SavedTab, type Settings, type Shortcut, type Tab
} from './model';
import { PhoneAi } from './ai';
import { blockedByDns } from './dns';
import { EMPTY_VAULT, putLogin, readVault, type Vault } from './passwords';
import { NO_BARS, PageLink, sendPageScripts, type PageBars } from './pages';
import { toggleAdsOn } from './ads';
import { EMPTY_CHAT, type AiChat, type AiSettings } from '../../../shared/ai';
import agentScript from 'virtual:agent';
import youtubeScript from '../../../electron/main/adblock/youtube.js?raw';
import type { FromPage } from './page-messages';
import { native, onNativeEvent, pushLines, pushReceived, send, type DownloadItem, type Insets, type NativeEvent, type Ready } from './native';

declare const __VERSION__: string;
declare const __AUTHOR__: string;
declare const __REPOSITORY__: string;
export const VERSION = __VERSION__;
export const AUTHOR = __AUTHOR__;

export type Panel = 'tabs' | 'menu' | 'bookmarks' | 'history' | 'downloads' | 'settings' | 'clear' | 'account' | 'ai' | 'ai-settings' | 'passwords' | 'edit-bookmark' | 'edit-shortcut' | null;
export interface UpdateInfo { 
  /** `ready`: Android đã tải xong, chờ cài. */
  status: 'idle' | 'checking' | 'current' | 'available' | 'ready' | 'error';
  version: string; message: string; url: string | null;
}

interface State {
  ready: boolean;
  platform: Ready['platform'];
  privateTabs: boolean;
  insets: Insets;
  systemDark: boolean | null;
  tabs: Tab[];
  active: string;
  closed: SavedTab[];
  library: Library;
  /** Lấy ra từ `library` để hiện và tìm; chỉ `setLibrary` được đổi. */
  bookmarks: Bookmark[];
  account: AccountState;
  ai: AiSettings | null;
  chat: AiChat;
  vault: Vault;
  /** Mật khẩu đã lưu không đọc được, nên không được ghi đè lên. */
  vaultLocked: boolean;
  /** Thanh hỏi mật khẩu và thanh dịch của từng tab. */
  bars: Record<string, PageBars>;
  shortcuts: Shortcut[];
  history: HistoryEntry[];
  downloads: DownloadItem[];
  settings: Settings;
  engines: Engine[];
  panel: Panel;
  /** Mục đang sửa trong hộp sửa dấu trang hoặc lối tắt; null là thêm mới. */
  editing: Bookmark | Shortcut | null;
  /** Đang gõ ở thanh địa chỉ. */
  typing: boolean;
  typed: string;
  find: { index: number; count: number } | null;
  toast: string | null;
  update: UpdateInfo;
}

export const useStore = create<State>()(() => ({
  ready: false, platform: 'android', privateTabs: false, insets: { top: 0, bottom: 0, left: 0, right: 0, keyboard: false }, systemDark: null,
  tabs: [], active: '', closed: [], library: EMPTY, bookmarks: [], account: SIGNED_OUT, ai: null, chat: EMPTY_CHAT, vault: EMPTY_VAULT, vaultLocked: false, bars: {}, shortcuts: [], history: [], downloads: [], settings: DEFAULT_SETTINGS, engines: [],
  panel: null, editing: null, typing: false, typed: '', find: null, toast: null, update: { status: 'idle', version: '', message: '', url: null }
}));
const get = useStore.getState;
const set = useStore.setState;

export const activeTab = (s: State): Tab | undefined => s.tabs.find((t) => t.id === s.active);
export const allEngines = (s: Pick<State, 'engines'>): Engine[] => [...BUILTIN_ENGINES, ...s.engines];
export const currentEngine = (s: State): Engine => allEngines(s).find((e) => e.id === s.settings.engine) ?? BUILTIN_ENGINES[0]!;

function makeTab(fields: Partial<Tab>): Tab {
  return { id: newId(), url: '', title: '', private: false, desktop: false, opener: null, loading: false, progress: 0, back: false, forward: false, error: null, live: false, ...fields };
}
const patchTab = (id: string, changes: Partial<Tab>): void => set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...changes } : t)) }));

/* ---- Tab ---- */

/** Tạo khung web cho tab nếu chưa có, ví dụ tab khôi phục từ lần trước. */
function wake(tab: Tab): void {
  if (tab.live || !tab.url) return;
  patchTab(tab.id, { live: true, loading: true, progress: 0, error: null, back: false, forward: false });
  send('tabOpen', { id: tab.id, url: tab.url, private: tab.private, desktop: tab.desktop, zoom: get().settings.zoom });
}

export function selectTab(id: string): void {
  const tab = get().tabs.find((t) => t.id === id);
  if (!tab) return;
  if (id !== get().active) stopFind();
  set({ active: id, panel: null, typing: false });
  wake(tab);
}

export function openTab(url = '', options: { private?: boolean; background?: boolean; opener?: string } = {}): void {
  const isPrivate = options.private ?? activeTab(get())?.private ?? false;
  if (isPrivate && !get().privateTabs) return notify('Máy này chưa mở được tab riêng tư. Hãy cập nhật Android System WebView trong CH Play.');
  const tab = makeTab({ url, private: isPrivate, opener: options.opener ?? null });
  set((s) => ({ tabs: [...s.tabs, tab] }));
  if (options.background) wake(tab);
  else selectTab(tab.id);
}

export function closeTab(id: string): void {
  const { tabs, active, closed } = get();
  const at = tabs.findIndex((t) => t.id === id);
  const tab = tabs[at];
  if (!tab) return;
  if (tab.live) send('tabClose', { id });
  forgetPage(id);
  const left = tabs.filter((t) => t.id !== id);
  const next = left.find((t) => t.id === tab.opener) ?? left.slice(0, at).reverse().find((t) => t.private === tab.private) ?? left.find((t) => t.private === tab.private) ?? left.at(-1);
  set({ tabs: left, closed: tab.url && !tab.private ? [savedTab(tab), ...closed].slice(0, MAX_CLOSED) : closed });
  if (left.length === 0) return openTab('', { private: false });
  if (id === active && next) {
    const panel = get().panel;
    selectTab(next.id);
    set({ panel: panel === 'tabs' ? 'tabs' : null });
  }
}

export function closeAll(isPrivate: boolean): void {
  for (const tab of get().tabs.filter((t) => t.private === isPrivate)) closeTab(tab.id);
}

export function reopenTab(saved?: SavedTab): void {
  const tab = saved ?? get().closed[0];
  if (!tab) return;
  set((s) => ({ closed: s.closed.filter((t) => t !== tab) }));
  openTab(tab.url, { private: false });
}

/** Mở địa chỉ hoặc từ khóa trong tab đang dùng. */
export function go(input: string): void {
  const resolved = resolveInput(input);
  if (!resolved) return;
  if (resolved.kind === 'url' && !isWeb(resolved.url)) return notify('WebCRM trên điện thoại chỉ mở được địa chỉ http và https.');
  openHere(resolved.kind === 'url' ? resolved.url : buildSearchUrl(currentEngine(get()).search, resolved.query));
}

export function openHere(url: string): void {
  set({ typing: false, panel: null });
  const tab = activeTab(get());
  if (!tab) return openTab(url);
  if (tab.live) {
    patchTab(tab.id, { url, loading: true, progress: 0, error: null });
    send('tabLoad', { id: tab.id, url });
  } else {
    patchTab(tab.id, { url, title: '' });
    wake(activeTab(get())!);
  }
}

export function goHome(): void {
  const tab = activeTab(get());
  if (!tab) return;
  stopFind();
  if (tab.live) send('tabClose', { id: tab.id });
  forgetPage(tab.id);
  patchTab(tab.id, { url: '', title: '', live: false, loading: false, back: false, forward: false, error: null });
  set({ panel: null, typing: false });
}

export function goBack(): void {
  const tab = activeTab(get());
  if (!tab?.url) return;
  if (tab.back) send('tabBack', { id: tab.id });
  else if (tab.opener && get().tabs.some((t) => t.id === tab.opener)) closeTab(tab.id);
  else goHome();
}

export function reload(): void {
  const tab = activeTab(get());
  if (!tab?.url) return;
  if (!tab.live) return wake(tab);
  patchTab(tab.id, { error: null, loading: true });
  send('tabReload', { id: tab.id });
}

export function setDesktop(on: boolean): void {
  const tab = activeTab(get());
  if (!tab) return;
  patchTab(tab.id, { desktop: on });
  if (tab.live) send('tabDesktop', { id: tab.id, on });
}

export function stopFind(): void {
  if (!get().find) return;
  set({ find: null });
  send('findStop', { id: get().active });
}

/** Nút Quay lại của Android: đóng thứ đang mở trên cùng trước, rồi mới lùi trang. */
function hardwareBack(): void {
  const { panel, typing, find } = get();
  if (typing) (document.activeElement as HTMLElement | null)?.blur(), set({ typing: false });
  else if (panel === 'edit-shortcut' || panel === 'menu' || panel === 'tabs') set({ panel: null });
  else if (panel) set({ panel: panel === 'clear' || panel === 'passwords' ? 'settings' : panel === 'ai-settings' ? 'ai' : null });
  else if (find) stopFind();
  else if (activeTab(get())?.url) goBack();
  else send('minimize', {});
}

/* ---- Dấu trang và tài khoản ---- */

function setLibrary(library: Library): void {
  set((s) => (s.library.nodes === library.nodes ? { library } : { library, bookmarks: bookmarksOf(library.nodes) }));
}
/** Người dùng sửa dấu trang; việc gửi lên tài khoản đi theo sau. */
export function changeBookmarks(change: (nodes: Node[]) => Node[]): void {
  const { library } = get();
  const nodes = change(library.nodes);
  if (nodes === library.nodes) return;
  setLibrary({ ...library, nodes });
  account.schedule();
}
export const account = new Account({
  library: () => get().library,
  setLibrary,
  show: (state) => set({ account: state })
});

/* ---- Dữ liệu ---- */

let toastTimer = 0;
export function notify(message: string): void {
  clearTimeout(toastTimer);
  set({ toast: message });
  toastTimer = window.setTimeout(() => set({ toast: null }), 4000);
}

export const changeSettings = (changes: Partial<Settings>): void => {
  set((s) => ({ settings: { ...s.settings, ...changes } }));
  if (changes.zoom) send('zoom', { value: changes.zoom });
  if ('blockDanger' in changes || 'blockAdult' in changes || 'blockGambling' in changes || 'allowed' in changes) sendSafety();
  if ('blockAds' in changes || 'adsAllowed' in changes) sendAds();
  if ('passwords' in changes) send('autofill', { device: get().settings.passwords === 'device' });
  if ('dns' in changes) void useSecureDns(changes.dns === 'always');
};

function sendSafety(): void {
  const { blockDanger: danger, blockAdult: adult, blockGambling: gambling, allowed } = get().settings;
  send('safety', { danger, adult, gambling, allowed, source: `https://raw.githubusercontent.com/${__REPOSITORY__}/danh-sach-chan` });
}

/* ---- Trang đang mở ---- */

function sendAds(): void {
  const { settings } = get();
  send('ads', { on: settings.blockAds, allowed: settings.adsAllowed });
  void sendPageScripts(agentScript, youtubeScript, settings).catch((error: unknown) => console.error('[webcrm] pageScripts:', error));
}
/** Bật hoặc tắt chặn quảng cáo cho website đang mở rồi tải lại trang. */
export function toggleAds(): void {
  const url = activeTab(get())?.url;
  if (!url) return;
  changeSettings({ adsAllowed: toggleAdsOn(url, get().settings.adsAllowed) });
  reload();
}

const links = new Map<string, PageLink>();
export const pageOf = (id: string): PageLink | undefined => links.get(id);
function forgetPage(id: string): void {
  links.get(id)?.dispose();
  links.delete(id);
  set((s) => { const { [id]: _, ...bars } = s.bars; return { bars }; });
}
function onPageMessage({ id, doc, origin, url, text }: Extract<NativeEvent, { type: 'page' }>): void {
  const tab = get().tabs.find((t) => t.id === id);
  if (!tab?.live) return;
  let message: FromPage;
  try {
    message = JSON.parse(text) as FromPage;
  } catch {
    return;
  }
  let link = links.get(id);
  if (!link) {
    link = new PageLink(id, tab.private, {
      vault: () => get().vault, changeVault, passwordsOn: () => get().settings.passwords === 'webcrm' && !get().vaultLocked, ads: () => get().settings,
      translate: () => { const s = get().settings; return { mode: s.translateMode, target: s.translateTarget, always: s.translateAlways, never: s.translateNever }; },
      loading: (tabId) => get().tabs.find((t) => t.id === tabId)?.loading ?? false,
      show: (tabId, bars) => { if (links.has(tabId)) set((s) => ({ bars: { ...s.bars, [tabId]: bars } })); }
    });
    links.set(id, link);
  }
  link.receive(doc, origin, url, message);
}
export const barsOf = (s: Pick<State, 'bars'>, id: string): PageBars => s.bars[id] ?? NO_BARS;

/* ---- Mật khẩu ---- */

export function changeVault(vault: Vault): void {
  if (get().vaultLocked) return;
  const before = get().vault;
  set({ vault });
  native('secretWrite', { name: 'passwords', text: JSON.stringify(vault) }).catch(() => {
    if (get().vault === vault) set({ vault: before });
    notify('Không lưu được mật khẩu trên máy này.');
  });
}
export function answerPassword(answer: 'save' | 'never' | 'dismiss', username = ''): void {
  const id = get().active;
  const bar = barsOf(get(), id).passwords;
  if (bar?.kind !== 'save') return pageOf(id)?.closeBar();
  const { vault } = get();
  if (answer === 'save') {
    changeVault(putLogin(vault, { origin: bar.origin, username: username.trim(), password: bar.password, used: Date.now() }));
    notify('Đã lưu mật khẩu trên máy này.');
  }
  if (answer === 'never') changeVault({ ...vault, never: [...new Set([...vault.never, bar.origin])] });
  pageOf(id)?.closeBar();
}
async function openVault(): Promise<void> {
  try {
    set({ vault: readVault(await native('secretRead', { name: 'passwords' })) });
  } catch (error) {
    console.error('[webcrm] Không mở được mật khẩu đã lưu:', error);
    set({ vaultLocked: true });
  }
}
/** Bỏ các mật khẩu không đọc được để bắt đầu lại. */
export function resetVault(): void {
  set({ vaultLocked: false });
  changeVault(EMPTY_VAULT);
}

/* ---- Trợ lý AI ---- */

export const ai = new PhoneAi({ settings: (settings) => set({ ai: settings }), chat: (chat) => set({ chat }) });
export function askAi(question: string, withPage: boolean): void {
  const tab = activeTab(get());
  const link = tab && pageOf(tab.id);
  const page = withPage && tab ? { title: tab.title, url: tab.url, read: () => (link ? link.ask('read') : Promise.reject(new Error('Trang này chưa sẵn sàng. Hãy tải lại trang rồi thử lại.'))) } : null;
  void ai.ask(question, page);
}

/* ---- DNS bảo mật ---- */

let secureDns = false;
async function useSecureDns(on: boolean): Promise<boolean> {
  if (on === secureDns) return on;
  secureDns = await native('dns', { on }).catch(() => false) && on;
  return secureDns === on;
}
/** Các trang đang được thử lại bằng DNS bảo mật; trang lỗi chờ tới khi có kết quả. */
const rescuing = new Map<string, string>();
function rescue(id: string, url: string, code: string): boolean {
  if (rescuing.get(id) === url) return true;
  if (get().settings.dns !== 'auto' || secureDns) return false;
  const check = blockedByDns(get().platform, url, code);
  if (!check) return false;
  rescuing.set(id, url);
  void check.then(async (blocked) => {
    const switched = blocked && await useSecureDns(true);
    rescuing.delete(id);
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab?.live || tab.url !== url || !tab.error) return;
    if (!switched) return patchTab(id, { loading: false });
    patchTab(id, { error: null, loading: true, progress: 0 });
    send('tabReload', { id });
    notify('Mạng này chặn tên của website. WebCRM đang mở lại bằng DNS bảo mật.');
  });
  return true;
}

/** Mở trang nguy hiểm dù đã được cảnh báo. */
export function openAnyway(): void {
  const tab = activeTab(get());
  if (!tab) return;
  patchTab(tab.id, { error: null, loading: true });
  send('tabAccept', { id: tab.id });
}

export function toggleBookmark(): void {
  const tab = activeTab(get());
  if (!tab || !isWeb(tab.url)) return;
  const saved = get().bookmarks.find((b) => b.url === tab.url);
  if (saved) return set({ panel: 'edit-bookmark', editing: saved });
  changeBookmarks((nodes) => addBookmark(nodes, { url: tab.url, title: tab.title || hostOf(tab.url), folder: '' }));
  notify('Đã lưu vào dấu trang. Bấm lại ngôi sao để sửa.');
}

export function clearHistory(since: number): void {
  set((s) => ({ history: s.history.filter((h) => h.time < since), closed: since === 0 ? [] : s.closed }));
}

function onTabEvent(event: Extract<NativeEvent, { type: 'tab' }>): void {
  const tab = get().tabs.find((t) => t.id === event.id);
  if (!tab?.live) return;
  const url = isWeb(event.url) ? event.url : tab.url;
  const waiting = event.error !== null && rescue(tab.id, url, event.error.code);
  patchTab(tab.id, { url, title: event.title, loading: event.loading || waiting, progress: event.progress, back: event.back, forward: event.forward, error: event.error });
  if (tab.loading && !event.loading && !event.error) pageOf(tab.id)?.translation.loaded();
  if (tab.private || event.error || !isWeb(event.url)) return;
  if (!event.loading && (tab.loading || tab.url !== url)) set((s) => ({ history: addVisit(s.history, { url, title: event.title || hostOf(url), time: Date.now() }) }));
  else if (event.title !== tab.title) set((s) => ({ history: renameVisit(s.history, url, event.title) }));
}

function onEvent(event: NativeEvent): void {
  switch (event.type) {
    case 'tab': return onTabEvent(event);
    case 'opened': {
      const tab = makeTab({ id: event.id, url: event.url, private: event.private, opener: event.opener, live: true, loading: true });
      set((s) => {
        const at = s.tabs.findIndex((t) => t.id === event.opener);
        return { tabs: [...s.tabs.slice(0, at + 1), tab, ...s.tabs.slice(at + 1)] };
      });
      return event.background ? notify('Đã mở trong tab mới') : selectTab(event.id);
    }
    case 'link': {
      const opener = get().tabs.find((t) => t.id === event.opener);
      if (!opener || !isWeb(event.url)) return;
      openTab(event.url, { private: opener.private, background: true, opener: opener.id });
      return notify('Đã mở trong tab mới');
    }
    case 'dark': return set({ systemDark: event.on });
    case 'closed': return closeTab(event.id);
    case 'crashed':
      forgetPage(event.id);
      patchTab(event.id, { live: false, loading: false, error: { code: 'CRASH', message: 'Trang này đã dừng đột ngột, thường do máy thiếu bộ nhớ.' } });
      return;
    case 'download': {
      const { type: _, ...item } = event;
      const known = get().downloads.find((d) => d.id === item.id);
      set((s) => ({ downloads: known ? s.downloads.map((d) => (d.id === item.id ? { ...d, ...item } : d)) : [{ ...item, time: Date.now() }, ...s.downloads].slice(0, 200) }));
      if (!known && item.status === 'running') notify(`Đang tải ${item.name}`);
      else if (known?.status === 'running' && item.status === 'done') notify(`Đã tải xong ${item.name}`);
      else if (item.status === 'failed' && known?.status !== 'failed') notify(`Không tải được ${item.name}`);
      return;
    }
    case 'found':
      if (event.id === get().active && get().find) set({ find: { index: event.index, count: event.count } });
      return;
    case 'insets': return set({ insets: event.insets });
    case 'open': return isWeb(event.url) ? openTab(event.url, { private: false }) : undefined;
    case 'lines': return pushLines(event.id, event.text);
    case 'received': return pushReceived(event.id, event.received, event.total);
    case 'page': return onPageMessage(event);
    case 'resume':
      if (Date.now() - checkedAt > CHECK_EVERY_MS && get().settings.checkUpdates) void checkUpdate(true);
      return account.refresh();
    case 'toast': return notify(event.text);
    case 'pause':
      flush();
      return installQuietly();
    case 'back': return hardwareBack();
  }
}

/* ---- Lưu xuống máy. Tab riêng tư không bao giờ được ghi. ---- */
const savedTab = ({ id, url, title, desktop }: Tab): SavedTab => ({ id, url, title, desktop });

function snapshot(s: State): Omit<Saved, 'bookmarks'> {
  const tabs = s.tabs.filter((t) => !t.private).map(savedTab);
  return {
    settings: s.settings, engines: s.engines, closed: s.closed, shortcuts: s.shortcuts, downloads: s.downloads,
    tabs: s.settings.restoreTabs ? tabs : [], active: tabs.some((t) => t.id === s.active) ? s.active : null
  };
}

const written = { state: '', history: '' };
/** Bản dấu trang đã ghi gần nhất. Dấu trang và sổ đồng bộ nằm chung một file để không bao giờ lệch nhau khi máy tắt giữa chừng. */
let writtenLibrary: Library = EMPTY;
const NOT_SAVED = 'Không lưu được dữ liệu. Hãy kiểm tra chỗ trống trên máy.';
let saveTimer = 0;
function flush(): void {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!get().ready) return;
  const { library } = get();
  if (library !== writtenLibrary) {
    const before = writtenLibrary;
    writtenLibrary = library;
    native('save', { name: 'library', text: JSON.stringify(library) }).catch(() => {
      writtenLibrary = before;
      notify(NOT_SAVED);
    });
  }
  for (const [name, value] of [['state', snapshot(get())], ['history', get().history]] as const) {
    const text = JSON.stringify(value);
    if (text === written[name]) continue;
    const before = written[name];
    written[name] = text;
    native('save', { name, text }).catch(() => {
      written[name] = before;
      notify(NOT_SAVED);
    });
  }
}

/* ---- Cập nhật ---- */
const CHECK_EVERY_MS = 60 * 60 * 1000;
let checkedAt = 0;
/** File của bản mới trên Android. */
let apk: ReleaseFile | null = null;
export async function checkUpdate(quiet: boolean): Promise<void> {
  if (get().update.status === 'checking') return;
  checkedAt = Date.now();
  const before = get().update;
  const result = (changes: Partial<UpdateInfo>): void => set({ update: { status: 'idle', version: '', message: '', url: null, ...changes } });
  // Đang có bản chờ cài thì hỏi lại trong im lặng, nút cập nhật không biến mất.
  if (!quiet || before.status !== 'ready') result({ status: 'checking' });
  try {
    const answer = await native('fetchText', { url: `https://api.github.com/repos/${__REPOSITORY__}/releases/latest`, limit: 1_000_000 });
    if (answer.status === 404) return quiet ? result(before) : result({ status: 'error', message: 'Kho GitHub chưa có bản phát hành nào.' });
    if (!answer.ok) throw new Error(String(answer.status));
    const { platform } = get();
    const release = parseRelease(JSON.parse(answer.text), __REPOSITORY__, { platform, arch: '', system: '' });
    if (!release) throw new Error('release');
    if (!isNewer(release.version, VERSION)) return result({ status: 'current' });
    if (platform === 'android' && !release.file) return quiet ? result(before) : result({ status: 'error', message: `Đã có bản ${release.version} nhưng chưa có file cho Android.` });
    if (before.status === 'ready' && before.version === release.version) return result(before);
    const found = { version: release.version, message: release.notes, url: release.file?.url ?? `https://github.com/${__REPOSITORY__}/releases/latest` };
    result({ status: 'available', ...found });
    if (release.file && get().settings.checkUpdates) {
      apk = release.file;
      const { url, size, sha256 } = release.file;
      await native('updateFetch', { url, size, sha256 }).then(() => result({ status: 'ready', ...found }), () => undefined);
    }
    if (quiet) notify(`Đã có WebCRM ${release.version}. Mở Cài đặt để cập nhật.`);
  } catch {
    if (quiet) result(before);
    else result({ status: 'error', message: 'Không hỏi được GitHub. Hãy kiểm tra mạng rồi thử lại.' });
  }
}

/** Người dùng bấm nút. Lần đầu Android hỏi có cho WebCRM cài ứng dụng không. */
export function installUpdate(): void {
  if (!apk) return;
  flush();
  native('updateInstall', { sha256: apk.sha256, asked: true }).catch(() => set((s) => ({ update: { ...s.update, status: 'available' } })));
}
/** Người dùng vừa rời WebCRM: hẹn cài nếu không làm mất gì. Android đóng ứng dụng khi cài, lần mở sau các tab hiện lại. */
function installQuietly(): void {
  const { update, settings, tabs, downloads } = get();
  if (!apk || update.status !== 'ready' || !settings.checkUpdates || !settings.restoreTabs) return;
  if (tabs.some((t) => t.private) || downloads.some((d) => d.status === 'running')) return;
  send('updateInstall', { sha256: apk.sha256, asked: false });
}

/* ---- Khởi động ---- */
export async function start(): Promise<void> {
  onNativeEvent(onEvent);
  const info = await native('ready', {});
  const { bookmarks: old, ...saved } = readSaved(info.state);
  const library = readLibrary(info.library, old);
  // Dấu trang của bản cũ được ghi sang file mới ở lần lưu đầu tiên.
  writtenLibrary = info.library ? library : EMPTY;
  const history = readHistory(info.history);
  written.state = info.state ?? '';
  written.history = info.history ?? '';
  const tabs = saved.settings.restoreTabs ? saved.tabs.map((t) => makeTab(t)) : [];
  set({ ...saved, library, bookmarks: bookmarksOf(library.nodes), tabs, history, active: tabs.find((t) => t.id === saved.active)?.id ?? tabs[0]?.id ?? '', platform: info.platform, privateTabs: info.privateTabs, insets: info.insets, systemDark: info.systemDark, ready: true });
  // Trước khi mở tab đầu tiên, để tab đó cũng được kiểm tra theo đúng cài đặt.
  sendSafety();
  sendAds();
  if (saved.settings.passwords === 'device') send('autofill', { device: true });
  await openVault();
  if (saved.settings.dns === 'always') await useSecureDns(true);
  const unfinished = saved.downloads.filter((d) => d.status === 'running').map((d) => d.id);
  if (unfinished.length > 0) send('downloadCheck', { ids: unfinished });
  if (info.launchUrl && isWeb(info.launchUrl)) openTab(info.launchUrl, { private: false });
  else if (tabs.length === 0) openTab('', { private: false });
  else selectTab(get().active);
  useStore.subscribe(() => { saveTimer ||= window.setTimeout(flush, 500); });
  if (writtenLibrary !== library) saveTimer = window.setTimeout(flush, 500);
  void account.open();
  void ai.open();
  if (saved.settings.checkUpdates) window.setTimeout(() => void checkUpdate(true), 10_000);
}
