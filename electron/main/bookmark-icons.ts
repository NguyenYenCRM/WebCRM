import { app, session, type Session } from 'electron';
import type { Bookmark, BookmarkTree } from '../database';
import type { ProfileContext } from './data-port';
import { favicon } from '../database/validate';
import { iconLinks } from './icon-parser';
import { readLimited } from './read-limited';
import { fetchIcon } from './site-icon';

const DELAY_MS = 1_500;
const AT_ONCE = 4;
/** Gom các biểu tượng vừa tìm được trong khoảng này rồi mới ghi: lần mở đầu sau khi cài có thể có hàng trăm cái về cùng lúc. */
const SAVE_EVERY_MS = 2_000;
/** Mỗi lần chỉ ghi chừng này website, để một lần ghi không đủ dài để thấy khựng. */
const SAVE_SITES = 50;
/** Mỗi lần mở ứng dụng chỉ hỏi chừng này website, để danh sách nhập vào có hàng nghìn mục không chiếm hết mạng. */
const MAX_SITES = 300;
const MAX_PAGE_BYTES = 3_000_000;
const TIMEOUT_MS = 10_000;
/** Không tìm thấy (có thể do mất mạng) thì một giờ sau mới hỏi lại. */
const RETRY_MS = 3_600_000;

const hasIcon = ({ faviconUrl }: Bookmark): boolean => faviconUrl?.startsWith('data:image/') ?? false;
const bookmarksIn = (nodes: (BookmarkTree | Bookmark)[]): Bookmark[] =>
  nodes.flatMap((n) => (n.type === 'folder' ? bookmarksIn(n.children) : [n]));

/** "www.a.vn" và "a.vn" là một website. Rỗng khi không phải trang web. */
export function siteKey(url: string): string {
  if (!URL.canParse(url)) return '';
  const { protocol, host } = new URL(url);
  return protocol === 'http:' || protocol === 'https:' ? host.replace(/^www\./, '') : '';
}

/** Trang vừa mở cho biết biểu tượng của nó: ghi cho đúng dấu trang đó, và cho dấu trang cùng website còn thiếu. */
export function applyIcon({ store }: ProfileContext, url: string, icon: string): boolean {
  const site = siteKey(url);
  const outdated = bookmarksIn(store.bookmarks.tree()).filter((b) => (b.url === url ? b.faviconUrl !== icon : !hasIcon(b) && site !== '' && siteKey(b.url) === site));
  for (const { id } of outdated) store.bookmarks.setIcon(id, icon);
  return outdated.length > 0;
}

/**
 * Tìm biểu tượng cho dấu trang chưa có: mới nhập từ trình duyệt khác, mới đồng bộ về, hoặc chưa mở lần nào.
 * Chỉ hỏi chính website đó, ở trang chủ, qua session riêng không cookie; không nhờ dịch vụ nào khác.
 */
export class BookmarkIcons {
  private readonly profiles = new Map<string, ProfileContext>();
  /** Website đã hỏi trong lần chạy này và kết quả. */
  private readonly asked = new Map<string, { at: number; icon: Promise<string | null>; failed: boolean }>();
  /** Biểu tượng đã tìm được, chờ ghi, theo từng hồ sơ rồi từng website. */
  private readonly found = new Map<ProfileContext, Map<string, string>>();
  private timer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private closed = false;
  private network: Session | null = null;
  private slots = AT_ONCE;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly onChanged: (profile: ProfileContext) => void,
    /** Trang nằm trong danh sách chặn thì không được gọi tới, dù chỉ để lấy hình. */
    private readonly blocked: (url: string, profile: ProfileContext) => boolean
  ) {}

  open(profile: ProfileContext): void {
    this.profiles.set(profile.id, profile);
    this.schedule();
  }

  close(profileId: string): void {
    this.profiles.delete(profileId);
  }

  closeAll(): void {
    this.saveSome();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.profiles.clear();
  }

  /** Dấu trang có thể vừa đổi. */
  schedule(): void {
    if (this.closed) return;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      for (const profile of this.profiles.values()) this.fill(profile);
    }, DELAY_MS);
  }

  private fill(profile: ProfileContext): void {
    const missing = Map.groupBy(bookmarksIn(profile.store.bookmarks.tree()).filter((b) => !hasIcon(b)), (b) => siteKey(b.url));
    missing.delete('');
    for (const [site, bookmarks] of missing) {
      const { host, origin } = new URL(bookmarks[0]!.url);
      const seen = profile.store.siteIcons.get(host);
      if (seen && favicon(seen)?.startsWith('data:')) {
        this.keep(profile, site, seen);
        continue;
      }
      if (this.blocked(origin, profile)) continue;
      let asked = this.asked.get(site);
      if (!asked || (asked.failed && Date.now() - asked.at > RETRY_MS)) {
        if (!asked && this.asked.size >= MAX_SITES) continue;
        // File nhập từ trình duyệt khác có thể ghi sẵn địa chỉ của biểu tượng.
        const entry = { at: Date.now(), icon: this.find(origin, bookmarks.map((b) => b.faviconUrl).find((u) => u !== null) ?? null, (url) => this.blocked(url, profile)), failed: false };
        void entry.icon.then((icon) => { entry.failed = icon === null; });
        this.asked.set(site, asked = entry);
      }
      void asked.icon.then((icon) => icon && this.keep(profile, site, icon));
    }
  }

  private keep(profile: ProfileContext, site: string, icon: string): void {
    if (this.closed) return;
    const found = this.found.get(profile) ?? new Map<string, string>();
    this.found.set(profile, found.set(site, icon));
    this.saveTimer ??= setTimeout(() => this.saveSome(), SAVE_EVERY_MS);
  }

  /** Đọc lại danh sách trước khi ghi, vì dấu trang có thể đã bị xóa hoặc hồ sơ đã đóng trong lúc chờ mạng. */
  private saveSome(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    for (const [profile, waiting] of this.found) {
      const icons = new Map([...waiting].slice(0, SAVE_SITES));
      for (const site of icons.keys()) waiting.delete(site);
      if (!waiting.size) this.found.delete(profile);
      if (this.profiles.get(profile.id) !== profile) continue;
      const { bookmarks } = profile.store;
      const changes = bookmarksIn(bookmarks.tree()).flatMap((b): [number, string][] => {
        const icon = hasIcon(b) ? undefined : icons.get(siteKey(b.url));
        return icon ? [[b.id, icon]] : [];
      });
      if (!changes.length) continue;
      bookmarks.setIcons(changes);
      this.onChanged(profile);
    }
    if (this.found.size) this.saveTimer = setTimeout(() => this.saveSome(), SAVE_EVERY_MS);
  }

  private async find(origin: string, known: string | null, blocked: (url: string) => boolean): Promise<string | null> {
    if (this.slots > 0) this.slots--;
    else await new Promise<void>((go) => this.waiting.push(go));
    try {
      if (this.closed) return null;
      const network = this.getNetwork();
      const candidates = [...(known ? [known] : []), ...(await this.links(network, origin)), `${origin}/favicon.ico`];
      for (const url of candidates.slice(0, 6)) {
        if (blocked(url)) continue;
        const icon = await fetchIcon(network, url, { credentials: 'omit' });
        if (icon) return icon;
      }
      return null;
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.slots++;
    }
  }

  private async links(network: Session, origin: string): Promise<string[]> {
    try {
      const response = await network.fetch(`${origin}/`, { credentials: 'omit', headers: { accept: 'text/html' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.headers.get('content-type')?.toLowerCase().includes('html')) return [];
      return iconLinks((await readLimited(response, MAX_PAGE_BYTES)).toString('utf8'), response.url || origin);
    } catch {
      return [];
    }
  }

  private getNetwork(): Session {
    if (!this.network) {
      this.network = session.fromPartition('webcrm-icons');
      this.network.setUserAgent(this.network.getUserAgent().replace(new RegExp(` (?:Electron|${app.getName()})/\\S+`, 'gi'), ''));
    }
    return this.network;
  }
}
