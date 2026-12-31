import type { Bookmark, BookmarkTree } from '../database';
import type { BookmarkItem, FolderItem } from '../../shared/library';

/** Giao diện không tải ảnh từ mạng, nên chỉ đưa favicon dạng data:. */
export function toBookmarkItem({ id, folderId, title, url, faviconUrl }: Bookmark): BookmarkItem {
  return { type: 'bookmark', id, folderId, title, url, icon: faviconUrl?.startsWith('data:image/') ? faviconUrl : null };
}

export function toFolderItem(tree: BookmarkTree): FolderItem {
  return {
    type: 'folder', id: tree.id, parentId: tree.parentId, isRoot: tree.kind !== 'normal', title: tree.title,
    children: tree.children.map((n) => (n.type === 'folder' ? toFolderItem(n) : toBookmarkItem(n)))
  };
}

export function findFolder(folders: FolderItem[], id: number): FolderItem | null {
  for (const folder of folders) {
    if (folder.id === id) return folder;
    const inner = findFolder(folder.children.filter((n) => n.type === 'folder'), id);
    if (inner) return inner;
  }
  return null;
}
