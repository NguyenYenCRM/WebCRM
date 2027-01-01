import type { NewTabData, RemovedFavorite, SiteLink } from '../../shared/settings';
import { resolveInput } from '../../shared/address';
import { toFolderItem } from './bookmark-view';
import type { ProfileContext } from './data-port';

const MAX_SITES = 8;
const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).hostname : '');

export function newTabData({ store }: ProfileContext): NewTabData {
  const recent: SiteLink[] = [];
  const seen = new Set<string>();
  const hidden = store.history.hiddenSites();
  for (const { url, title, lastVisitedAt } of store.history.recentSites(100)) {
    const host = hostOf(url);
    if (seen.has(host) || lastVisitedAt <= (hidden.get(host) ?? -1)) continue;
    seen.add(host);
    recent.push({ url, title, icon: store.siteIcons.get(host) });
    if (recent.length === MAX_SITES) break;
  }
  const bar = store.bookmarks.tree()[0];
  const favorites = bar ? toFolderItem(bar).children.filter((n) => n.type === 'bookmark').slice(0, MAX_SITES) : [];
  return {
    shortcuts: store.shortcuts.list().map(({ id, title, url, iconUrl }) => ({
      id, title, url, icon: iconUrl?.startsWith('data:image/') ? iconUrl : store.siteIcons.get(hostOf(url))
    })),
    favorites: favorites.map(({ id, title, url, icon }) => ({ id, title, url, icon })),
    recent
  };
}

export function saveShortcut({ store }: ProfileContext, id: number | null, title: string, address: string): void {
  const resolved = resolveInput(address);
  if (resolved?.kind !== 'url' || !/^https?:/.test(resolved.url)) throw new Error('Địa chỉ website không hợp lệ.');
  const { url } = resolved;
  if (id === null) store.shortcuts.add({ url, title: title.trim(), iconUrl: store.siteIcons.get(hostOf(url)) });
  else store.shortcuts.update(id, { url, title: title.trim() || hostOf(url) });
}

export function removeFavorite({ store: { bookmarks } }: ProfileContext, id: number): RemovedFavorite {
  const { title, url, faviconUrl, folderId, createdAt } = bookmarks.get(id);
  const index = bookmarks.children(folderId).findIndex((n) => n.type === 'bookmark' && n.id === id);
  bookmarks.delete({ type: 'bookmark', id });
  return { title, url, icon: faviconUrl, folderId, index, createdAt };
}

/** Lối tắt giữ biểu tượng riêng, để không mất khi người dùng xóa lịch sử. */
export function rememberIcon({ store }: ProfileContext, url: string, icon: string): void {
  const host = hostOf(url);
  store.siteIcons.set(host, icon);
  for (const s of store.shortcuts.list()) {
    if (hostOf(s.url) === host && s.iconUrl !== icon) store.shortcuts.update(s.id, { iconUrl: icon });
  }
}
