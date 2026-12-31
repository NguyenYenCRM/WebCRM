import { randomUUID, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { nativeImage, WebContentsView, type ContextMenuParams, type MenuItem, type Session, type WebContents, type BaseWindow } from 'electron';
import type { Anchor, ExtensionItem, ExtensionSource, PendingExtension, ToolbarExtension } from '../../../shared/extensions';
import type { ProfileStore } from '../../database';
import { extensionsOf, ExtensionHost, MODERN, type ExtensionBrowser } from './host';
import { describePermissions, filtersNetwork, iconPath, limitsOf, localize, optionsPage, parseManifest, permissionsOf, withKey, type Manifest } from './manifest';
import { idFromKey, MAX_BYTES, MAX_FILES, readCrx, readZip, safePath, type Files } from './package-file';
import { downloadCrx } from './web-store';

const KEY = 'extensions.installed';
const ID = /^[a-p]{32}$/;
const FOLDER = /^[\w.-]+$/;

interface Installed {
  id: string;
  /** Tên thư mục của phiên bản đang dùng, trong thư mục của tiện ích. */
  folder: string;
  source: ExtensionSource;
  enabled: boolean;
  pinned: boolean;
}
interface Known extends Installed {
  manifest: Manifest | null;
  error: string | null;
}
interface Pending {
  id: string;
  files: Files;
  manifest: Manifest;
  source: ExtensionSource;
}

export interface ManagerOptions {
  session: Session;
  store: ProfileStore;
  /** Nơi giữ tiện ích của riêng hồ sơ này. */
  directory: string;
  browser: ExtensionBrowser;
  /** Có tiện ích cần lọc mạng: WebCRM phải thôi tự nghe webRequest trên session này. */
  onFiltering(on: boolean): void;
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Tiện ích của MỘT hồ sơ: cài, bật, tắt, gỡ và nạp lại khi mở ứng dụng. Phiên riêng tư không có đối tượng này. */
export class ExtensionManager {
  /** Xong khi mọi tiện ích đang bật đã được nạp. */
  readonly ready: Promise<void>;
  private known: Known[] = [];
  private pending = new Map<string, Pending>();
  private host: ExtensionHost | null = null;
  /** Các việc nạp và gỡ chạy lần lượt để không giẫm lên nhau. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private options: ManagerOptions) {
    this.known = this.readSaved().map((saved) => {
      try {
        return { ...saved, manifest: parseManifest(readFileSync(join(this.path(saved), 'manifest.json'), 'utf8')), error: null };
      } catch {
        return { ...saved, manifest: null, error: 'File của tiện ích bị mất hoặc hỏng. Hãy gỡ rồi cài lại.' };
      }
    });
    this.sweep();
    this.updateFiltering();
    this.ready = this.run(async () => {
      for (const item of this.known) if (item.enabled) await this.load(item);
    });
  }

  private readSaved(): Installed[] {
    const saved = this.options.store.settings.get<unknown>(KEY, []);
    return (Array.isArray(saved) ? saved : []).filter((i: Partial<Installed> | null): i is Installed =>
      typeof i?.id === 'string' && ID.test(i.id) && typeof i.folder === 'string' && FOLDER.test(i.folder));
  }

  private save(): void {
    this.options.store.settings.set(KEY, this.known.map(({ id, folder, source, enabled, pinned }) => ({ id, folder, source, enabled, pinned })));
    this.updateFiltering();
    this.options.browser.listChanged();
  }

  private updateFiltering(): void {
    this.options.onFiltering(this.known.some((i) => i.enabled && i.manifest && filtersNetwork(i.manifest)));
  }

  private path({ id, folder }: Installed): string {
    return join(this.options.directory, id, folder);
  }

  private find(id: string): Known {
    const item = this.known.find((i) => i.id === id);
    if (!item) throw new Error('Không tìm thấy tiện ích này.');
    return item;
  }

  private run<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** Dọn bản cũ và dữ liệu của tiện ích đã gỡ mà lúc đó Chromium còn giữ. */
  private sweep(): void {
    const drop = (path: string): void => {
      try {
        rmSync(path, { recursive: true, force: true });
      } catch (error) {
        console.error('[webcrm] Chưa xóa được file tiện ích cũ:', error);
      }
    };
    const { directory, session } = this.options;
    const list = (path: string): string[] => (existsSync(path) ? readdirSync(path) : []);
    for (const id of list(directory)) {
      const item = this.known.find((i) => i.id === id);
      if (!item) drop(join(directory, id));
      else for (const folder of list(join(directory, id))) if (folder !== item.folder) drop(join(directory, id, folder));
    }
    if (!session.storagePath) return;
    for (const kind of ['Local Extension Settings', 'Sync Extension Settings']) {
      for (const id of list(join(session.storagePath, kind))) if (ID.test(id) && !this.known.some((i) => i.id === id)) drop(join(session.storagePath, kind, id));
    }
  }

  private async load(item: Known): Promise<void> {
    if (!item.manifest) return;
    this.host ??= new ExtensionHost(this.options.session, this.options.browser);
    try {
      const extension = await extensionsOf(this.options.session).loadExtension(this.path(item), { allowFileAccess: false });
      if (extension.id !== item.id) {
        extensionsOf(this.options.session).removeExtension(extension.id);
        throw new Error('Mã của tiện ích không khớp.');
      }
      item.error = null;
    } catch (error) {
      console.error('[webcrm] Không nạp được tiện ích:', error);
      item.error = `Không chạy được: ${message(error).split('\n')[0]!.replace(/^Loading extension at .* failed with: /, '')}`;
    }
  }

  /** Electron không tự bật các danh sách chặn mà manifest ghi là bật sẵn. Bật một lần lúc cài là đủ, Chromium nhớ các lần sau. */
  private async enableRulesets(id: string): Promise<void> {
    const { webContents } = new WebContentsView({ webPreferences: { session: this.options.session, sandbox: true } });
    try {
      await webContents.loadURL(`chrome-extension://${id}/manifest.json`);
      await webContents.executeJavaScript(`chrome.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: chrome.runtime.getManifest().declarative_net_request.rule_resources.filter((r) => r.enabled).map((r) => r.id)
      })`);
    } catch (error) {
      console.error('[webcrm] Chưa bật được danh sách chặn kèm sẵn:', error);
    } finally {
      webContents.close();
    }
  }

  private unload(id: string): void {
    this.host?.closePopup();
    if (extensionsOf(this.options.session).getExtension(id)) extensionsOf(this.options.session).removeExtension(id);
    for (const { contents } of this.options.browser.tabs()) if (contents.getURL().startsWith(`chrome-extension://${id}/`)) contents.close();
  }

  // ---- Danh sách ----------------------------------------------------------

  list(): ExtensionItem[] {
    return this.known.map((item) => {
      const m = item.manifest;
      const read = this.reader(item);
      return {
        id: item.id, source: item.source, enabled: item.enabled, pinned: item.pinned, error: item.error,
        name: m ? localize(m, m.name, read) : item.id,
        version: m?.version ?? '',
        description: m ? localize(m, m.description ?? '', read).slice(0, 500) : '',
        icon: m ? this.picture(m, (p) => this.readOwn(item, p)) : null,
        hasOptions: !!m && optionsPage(m) !== null,
        permissions: m ? permissionsOf(m) : [],
        limits: m ? limitsOf(m, MODERN) : []
      };
    });
  }

  private readOwn(item: Installed, path: string): Buffer | null {
    const safe = safePath(path.replace(/^\.?\//, ''));
    try {
      return safe ? readFileSync(join(this.path(item), safe)) : null;
    } catch {
      return null;
    }
  }
  private reader = (item: Installed) => (path: string): string | null => this.readOwn(item, path)?.toString('utf8') ?? null;

  private picture(m: Manifest, read: (path: string) => Buffer | null | undefined): string | null {
    const path = iconPath(m);
    const bytes = path ? read(path) : null;
    if (!bytes) return null;
    const image = nativeImage.createFromBuffer(bytes);
    return image.isEmpty() ? null : image.resize({ width: 64, height: 64, quality: 'best' }).toDataURL();
  }

  private labels = new Map<string, { name: string; icon: string | null }>();
  /** Nút trên thanh công cụ cho tab đang mở. Được hỏi rất thường xuyên nên tên và hình được giữ sẵn. */
  toolbar(contentsId: number | null): ToolbarExtension[] {
    return this.known.flatMap((item) => {
      if (!item.enabled || item.error || !item.manifest || !this.host) return [];
      const key = `${item.id}/${item.folder}`;
      let label = this.labels.get(key);
      if (!label) {
        label = { name: localize(item.manifest, item.manifest.name, this.reader(item)), icon: this.picture(item.manifest, (p) => this.readOwn(item, p)) };
        this.labels.set(key, label);
      }
      const button = this.host.toolbar(item.id, label.name, item.pinned, contentsId);
      return [{ ...button, icon: button.icon ?? label.icon }];
    });
  }

  has(id: string): boolean {
    return this.known.some((i) => i.id === id);
  }

  // ---- Cài ----------------------------------------------------------------

  async prepareStore(id: string): Promise<PendingExtension> {
    const crx = readCrx(await downloadCrx(id));
    if (crx.id !== id) throw new Error('Gói tải về không phải tiện ích bạn chọn.');
    return this.propose(crx.files, crx.key, 'store');
  }

  async prepareFile(path: string): Promise<PendingExtension> {
    if ((await stat(path)).size > MAX_BYTES) throw new Error('Gói tiện ích quá lớn.');
    const bytes = await readFile(path);
    if (bytes.toString('latin1', 0, 4) !== 'Cr24') return this.propose(readZip(bytes), null, 'file');
    const crx = readCrx(bytes);
    return this.propose(crx.files, crx.key, 'file');
  }

  async prepareFolder(root: string): Promise<PendingExtension> {
    if (!existsSync(join(root, 'manifest.json'))) throw new Error('Thư mục này không có file manifest.json.');
    const files: Files = new Map();
    let total = 0;
    const walk = async (folder: string): Promise<void> => {
      for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        if (entry.isDirectory()) await walk(path);
        else if (entry.isFile() && safePath(path)) {
          total += (await stat(join(root, path))).size;
          if (total > MAX_BYTES || files.size >= MAX_FILES) throw new Error('Thư mục này quá lớn.');
          files.set(path, await readFile(join(root, path)));
        }
      }
    };
    await walk('');
    return this.propose(files, null, 'file');
  }

  /** null khi bản trên cửa hàng không mới hơn. */
  async prepareUpdate(id: string): Promise<PendingExtension | null> {
    const found = await this.prepareStore(id);
    if (found.version !== this.find(id).manifest?.version) return found;
    this.cancel(found.token);
    return null;
  }

  private propose(all: Files, key: string | null, source: ExtensionSource): PendingExtension {
    // Nhiều gói zip bọc mọi thứ trong một thư mục.
    const manifestPath = all.has('manifest.json') ? 'manifest.json' : [...all.keys()].filter((p) => p.endsWith('/manifest.json')).sort((a, b) => a.length - b.length)[0];
    if (!manifestPath) throw new Error('Gói này không có file manifest.json nên không phải tiện ích.');
    const root = manifestPath.slice(0, -'manifest.json'.length);
    const files: Files = new Map([...all].filter(([p]) => p.startsWith(root) && !p.startsWith(`${root}_metadata/`)).map(([p, data]) => [p.slice(root.length), data]));
    const text = files.get('manifest.json')!.toString('utf8');
    const manifest = parseManifest(text);
    // Không có khóa thì tạo từ tên, để cài lại cùng tiện ích vẫn giữ dữ liệu của nó.
    manifest.key = key ?? manifest.key ?? createHash('sha256').update(`webcrm:${manifest.name}`).digest('base64');
    files.set('manifest.json', Buffer.from(withKey(text, manifest.key)));
    const id = idFromKey(Buffer.from(manifest.key.replace(/-----[^-]+-----|\s/g, ''), 'base64'));
    const token = randomUUID();
    this.pending.clear();
    this.pending.set(token, { id, files, manifest, source });
    const read = (path: string): string | null => files.get(path)?.toString('utf8') ?? null;
    return {
      token, version: manifest.version,
      name: localize(manifest, manifest.name, read),
      description: localize(manifest, manifest.description ?? '', read).slice(0, 500),
      icon: this.picture(manifest, (p) => files.get(safePath(p.replace(/^\.?\//, '')) ?? '')),
      permissions: permissionsOf(manifest),
      limits: limitsOf(manifest, MODERN),
      replaces: this.known.find((i) => i.id === id)?.manifest?.version ?? null
    };
  }

  cancel(token: string): void {
    this.pending.delete(token);
  }

  /** Người dùng đã xem quyền và đồng ý. */
  confirm(token: string): Promise<string> {
    const found = this.pending.get(token);
    this.pending.delete(token);
    if (!found) return Promise.reject(new Error('Yêu cầu cài đã hết hạn. Hãy thử lại.'));
    return this.run(async () => {
      const { id, files, manifest, source } = found;
      const old = this.known.find((i) => i.id === id);
      const item: Known = {
        id, source, manifest, error: null, enabled: true, pinned: old?.pinned ?? true,
        folder: `${manifest.version}-${randomUUID().slice(0, 8)}`
      };
      const target = this.path(item);
      try {
        for (const [path, data] of files) {
          const file = join(target, path);
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, data);
        }
        if (old) this.unload(id);
        await this.load(item);
        if (item.error) throw new Error(item.error);
        if (manifest.declarative_net_request?.rule_resources?.length) await this.enableRulesets(id);
      } catch (error) {
        rmSync(target, { recursive: true, force: true });
        if (old?.enabled) await this.load(old);
        throw error;
      }
      this.known = old ? this.known.map((i) => (i === old ? item : i)) : [...this.known, item];
      this.save();
      if (old) rmSync(this.path(old), { recursive: true, force: true });
      return localize(manifest, manifest.name, (p) => files.get(p)?.toString('utf8') ?? null);
    });
  }

  // ---- Bật, tắt, gỡ --------------------------------------------------------

  setEnabled(id: string, enabled: boolean): Promise<void> {
    return this.run(async () => {
      const item = this.find(id);
      if (item.enabled === enabled) return;
      item.enabled = enabled;
      this.updateFiltering();
      if (enabled) await this.load(item);
      else {
        this.unload(id);
        item.error = null;
      }
      this.save();
    });
  }

  setPinned(id: string, pinned: boolean): void {
    this.find(id).pinned = pinned;
    this.save();
  }

  remove(id: string): Promise<void> {
    return this.run(async () => {
      const item = this.find(id);
      this.unload(id);
      this.known = this.known.filter((i) => i !== item);
      this.save();
      rmSync(join(this.options.directory, id), { recursive: true, force: true });
      await this.options.session.clearData({ origins: [`chrome-extension://${id}`] }).catch(() => undefined);
    });
  }

  /** Xóa dữ liệu website cũng xóa phần chạy nền của tiện ích, nên phải nạp lại. */
  reload(): Promise<void> {
    return this.run(async () => {
      for (const item of this.known.filter((i) => i.enabled)) {
        this.unload(item.id);
        await this.load(item);
      }
    });
  }

  // ---- Dùng ----------------------------------------------------------------

  optionsUrl(id: string): string | null {
    const item = this.find(id);
    const page = item.enabled && item.manifest ? optionsPage(item.manifest) : null;
    return page ? new URL(page, `chrome-extension://${id}/`).href : null;
  }
  addTab(contents: WebContents, window: BaseWindow): void {
    this.host?.addTab(contents, window);
  }
  selectTab(contents: WebContents): void {
    this.host?.selectTab(contents);
  }
  activate(id: string, contents: WebContents, anchor: Anchor): void {
    if (this.find(id).enabled) this.host?.activate(id, contents, anchor);
  }
  menuItems(contents: WebContents, params: ContextMenuParams): MenuItem[] {
    return this.host?.menuItems(contents, params) ?? [];
  }
  /** Trang nền hoặc cửa sổ do tiện ích mở, không phải tab. */
  confine(contents: WebContents): void {
    this.host?.confine(contents);
  }
}

export const permissionTexts = (permissions: string[]): string[] => describePermissions(permissions, []);
