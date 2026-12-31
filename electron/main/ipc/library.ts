import { app } from 'electron';
import { DOWNLOAD_ACTIONS, HISTORY_RANGES, LIBRARY_CHANNELS as C, type DownloadList, type NodeRef } from '../../../shared/library';
import type { BrowserWindowController } from '../browser-window';
import { toFolderItem } from '../bookmark-view';
import { chooseDownloadDirectory, clearHistory, confirm, deleteHistorySite, exportBookmarks, importBookmarks, openDownload } from '../library-actions';
import { popupBookmarkMenu, popupFolderMenu } from '../menu';
import { asBoolean, asInteger, asOneOf, asRecord, asString } from './validate';

export type Handle = (channel: string, run: (c: BrowserWindowController, ...args: unknown[]) => unknown) => void;

const TITLE = 1000;
const URL_LENGTH = 100_000;
const asId = (value: unknown): number => asInteger(value, 1, Number.MAX_SAFE_INTEGER);
const asNode = (value: unknown): NodeRef => {
  const r = asRecord(value);
  return { type: asOneOf(r['type'], ['folder', 'bookmark'] as const), id: asId(r['id']) };
};

function hostOf(url: string): string {
  return URL.canParse(url) ? new URL(url).host : '';
}

export function registerLibraryIpc(handle: Handle): void {
  registerBookmarks(handle);
  registerHistory(handle);
  registerDownloads(handle);
}

function registerBookmarks(handle: Handle): void {
  handle(C.bookmarksTree, (c) => c.profile.store.bookmarks.tree().map(toFolderItem));
  handle(C.bookmarksToggle, (c) => c.bookmarkCurrent());
  handle(C.bookmarksAddPage, (c, page, folderId, index) => {
    const r = asRecord(page);
    c.bookmarkPage(
      { url: asString(r['url'], URL_LENGTH), title: asString(r['title'], TITLE) },
      asId(folderId), index === undefined ? undefined : asInteger(index, 0, 1_000_000)
    );
  });
  handle(C.bookmarksUpdate, (c, id, value) => {
    const r = asRecord(value);
    const { bookmarks } = c.profile.store;
    const updated = bookmarks.update(asId(id), { title: asString(r['title'], TITLE), url: asString(r['url'], URL_LENGTH) });
    const folderId = asId(r['folderId']);
    if (folderId !== updated.folderId) bookmarks.move(updated, folderId);
    c.libraryChanged('bookmarks');
  });
  handle(C.bookmarksFolder, (c, title, parentId) => {
    const { id } = c.profile.store.bookmarks.createFolder({ title: asString(title, TITLE), parentId: asId(parentId) });
    c.libraryChanged('bookmarks');
    return id;
  });
  handle(C.bookmarksRename, (c, id, title) => {
    c.profile.store.bookmarks.renameFolder(asId(id), asString(title, TITLE));
    c.libraryChanged('bookmarks');
  });
  handle(C.bookmarksDelete, async (c, value) => {
    const node = asNode(value);
    const { bookmarks } = c.profile.store;
    if (node.type === 'folder' && bookmarks.children(node.id).length > 0) {
      const { title } = bookmarks.getFolder(node.id);
      if (!(await confirm(c.window, `Xóa thư mục "${title}"?`, 'Mọi dấu trang bên trong cũng bị xóa.', 'Xóa'))) return false;
    }
    bookmarks.delete(node);
    c.libraryChanged('bookmarks');
    return true;
  });
  handle(C.bookmarksMove, (c, node, folderId, index) => {
    c.profile.store.bookmarks.move(asNode(node), asId(folderId), index === undefined ? undefined : asInteger(index, 0, 1_000_000));
    c.libraryChanged('bookmarks');
  });
  handle(C.bookmarksSort, (c, folderId) => {
    c.profile.store.bookmarks.sortByTitle(asId(folderId));
    c.libraryChanged('bookmarks');
  });
  handle(C.bookmarksImport, async (c) => {
    const message = await importBookmarks(c.window, c.profile);
    if (message) c.libraryChanged('bookmarks');
    return message;
  });
  handle(C.bookmarksExport, (c) => exportBookmarks(c.window, c.profile));
  handle(C.bookmarksMenu, (c, value, kind) => {
    const node = asNode(value);
    if (asOneOf(kind, ['open', 'context'] as const) === 'context') popupBookmarkMenu(c, node);
    else if (node.type === 'folder') popupFolderMenu(c, node.id);
  });
}

function registerHistory(handle: Handle): void {
  handle(C.historyList, (c, value) => {
    const r = asRecord(value);
    return c.profile.store.history
      .list({ text: asString(r['text'], TITLE), limit: asInteger(r['limit'], 1, 1000) })
      .map(({ id, url, host, title, visitedAt }) => ({ id, url, host, title, visitedAt, icon: c.profile.store.siteIcons.get(host) }));
  });
  handle(C.historyDelete, (c, id) => {
    c.profile.store.history.delete(asId(id));
    c.libraryChanged('history');
  });
  handle(C.historyDeleteSite, async (c, host) => {
    const done = await deleteHistorySite(c.window, c.profile, asString(host, 300));
    if (done) c.libraryChanged('history');
    return done;
  });
  handle(C.historyClear, async (c, range) => {
    const done = await clearHistory(c.window, c.profile, asOneOf(range, HISTORY_RANGES));
    if (done) {
      if (range === 'all') c.forgetOpenHistory();
      c.libraryChanged('history');
    }
    return done;
  });
}

function registerDownloads(handle: Handle): void {
  handle(C.downloadsList, (c, text): DownloadList => ({
    items: c.profile.downloads.list({ text: asString(text, TITLE), limit: 200 }).map((d) => ({
      id: d.id, fileName: d.fileName, host: hostOf(d.url), state: d.state,
      totalBytes: d.totalBytes, receivedBytes: d.receivedBytes, bytesPerSecond: d.bytesPerSecond
    })),
    directory: c.profile.store.settings.get('downloads.directory') ?? app.getPath('downloads'),
    askBeforeSave: c.profile.store.settings.get('downloads.askBeforeSave')
  }));
  handle(C.downloadsAction, async (c, action, value) => {
    const id = asId(value);
    const { downloads } = c.profile;
    switch (asOneOf(action, DOWNLOAD_ACTIONS)) {
      case 'pause': return downloads.pause(id);
      case 'resume': return downloads.resume(id);
      case 'cancel': return downloads.cancel(id);
      case 'retry': return downloads.retry(id);
      case 'open':
        if (/\.pdf$/i.test(c.profile.store.downloads.get(id).fileName)) return c.openPdf(downloads.pathOf(id));
        return openDownload(c.window, c.profile, id);
      case 'show': return downloads.showInFolder(id);
      case 'remove': return downloads.remove(id);
    }
  });
  handle(C.downloadsClear, (c) => c.profile.downloads.clearFinished());
  handle(C.downloadsDirectory, async (c) => {
    await chooseDownloadDirectory(c.window, c.profile);
    c.libraryChanged('downloads');
  });
  handle(C.downloadsAsk, (c, ask) => {
    c.profile.store.settings.set('downloads.askBeforeSave', asBoolean(ask));
    c.libraryChanged('downloads');
  });
}
