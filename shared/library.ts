/** Kiểu dữ liệu và API của dấu trang, lịch sử, tải xuống. */

export type LibraryTopic = 'bookmarks' | 'history' | 'downloads' | 'newtab' | 'sync' | 'extensions' | 'ai' | 'passwords';
export type HistoryRange = 'hour' | 'day' | 'week' | 'month' | 'all';
export const HISTORY_RANGES: readonly HistoryRange[] = ['hour', 'day', 'week', 'month', 'all'];

export interface BookmarkItem {
  type: 'bookmark';
  id: number;
  folderId: number;
  title: string;
  url: string;
  /** Chỉ data: URL; null khi chưa có. */
  icon: string | null;
}

export interface FolderItem {
  type: 'folder';
  id: number;
  parentId: number | null;
  /** Thư mục gốc không sửa, chuyển hay xóa được. */
  isRoot: boolean;
  title: string;
  children: BookmarkNode[];
}

export type BookmarkNode = BookmarkItem | FolderItem;
export interface NodeRef {
  type: BookmarkNode['type'];
  id: number;
}

export interface PageLink {
  url: string;
  /** Để trống thì dùng địa chỉ làm tên. */
  title: string;
}

export interface HistoryItem {
  id: number;
  url: string;
  host: string;
  title: string;
  icon: string | null;
  visitedAt: number;
}

export interface DownloadInfo {
  id: number;
  fileName: string;
  host: string;
  state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted';
  /** 0 khi máy chủ không cho biết dung lượng. */
  totalBytes: number;
  receivedBytes: number;
  bytesPerSecond: number;
}

export const DOWNLOAD_ACTIONS = ['pause', 'resume', 'cancel', 'retry', 'open', 'show', 'remove'] as const;
export type DownloadAction = (typeof DOWNLOAD_ACTIONS)[number];

export interface DownloadList {
  items: DownloadInfo[];
  directory: string;
  askBeforeSave: boolean;
}

export const LIBRARY_CHANNELS = {
  bookmarksTree: 'webcrm:bookmarks-tree',
  bookmarksToggle: 'webcrm:bookmarks-add-current',
  bookmarksAddPage: 'webcrm:bookmarks-add-page',
  bookmarksUpdate: 'webcrm:bookmarks-update',
  bookmarksFolder: 'webcrm:bookmarks-create-folder',
  bookmarksRename: 'webcrm:bookmarks-rename-folder',
  bookmarksDelete: 'webcrm:bookmarks-delete',
  bookmarksMove: 'webcrm:bookmarks-move',
  bookmarksSort: 'webcrm:bookmarks-sort',
  bookmarksImport: 'webcrm:bookmarks-import',
  bookmarksExport: 'webcrm:bookmarks-export',
  bookmarksMenu: 'webcrm:bookmarks-menu',
  historyList: 'webcrm:history-list',
  historyDelete: 'webcrm:history-delete',
  historyDeleteSite: 'webcrm:history-delete-site',
  historyClear: 'webcrm:history-clear',
  downloadsList: 'webcrm:downloads-list',
  downloadsAction: 'webcrm:downloads-action',
  downloadsClear: 'webcrm:downloads-clear',
  downloadsDirectory: 'webcrm:downloads-directory',
  downloadsAsk: 'webcrm:downloads-ask',
  changed: 'webcrm:library-changed'
} as const;

export interface LibraryApi {
  bookmarks: {
    tree(): Promise<FolderItem[]>;
    /** Lưu trang đang mở (nếu chưa lưu) và trả về mã dấu trang. */
    addCurrent(): Promise<number | null>;
    /** Lưu trang được kéo thả vào vị trí `index`; trang đã lưu thì được chuyển tới đó. */
    addPage(page: PageLink, folderId: number, index?: number): Promise<void>;
    update(id: number, changes: { title: string; url: string; folderId: number }): Promise<void>;
    createFolder(title: string, parentId: number): Promise<number>;
    renameFolder(id: number, title: string): Promise<void>;
    /** Trả về false khi người dùng hủy. */
    remove(node: NodeRef): Promise<boolean>;
    move(node: NodeRef, folderId: number, index?: number): Promise<void>;
    sort(folderId: number): Promise<void>;
    importHtml(): Promise<string | null>;
    exportHtml(): Promise<string | null>;
    /** Menu gốc cho một mục trên thanh dấu trang. */
    showMenu(node: NodeRef, kind: 'open' | 'context'): Promise<void>;
  };
  history: {
    list(query: { text: string; limit: number }): Promise<HistoryItem[]>;
    remove(id: number): Promise<void>;
    removeSite(host: string): Promise<boolean>;
    clear(range: HistoryRange): Promise<boolean>;
  };
  downloads: {
    list(text: string): Promise<DownloadList>;
    run(action: DownloadAction, id: number): Promise<void>;
    clearFinished(): Promise<void>;
    chooseDirectory(): Promise<void>;
    setAsk(ask: boolean): Promise<void>;
  };
  onLibraryChanged(listener: (topic: LibraryTopic) => void): () => void;
}
