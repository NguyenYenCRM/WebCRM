import type { BookmarkItem, BookmarkNode, FolderItem, NodeRef } from '../../../shared/library';

export interface FolderOption {
  id: number;
  label: string;
}

/** Danh sách thư mục phẳng cho ô chọn; bỏ thư mục `except` và mọi thứ bên trong nó. */
export function folderOptions(folders: FolderItem[], except?: number, depth = 0): FolderOption[] {
  return folders.flatMap((f) =>
    f.id === except
      ? []
      : [
          { id: f.id, label: `${'\u2003'.repeat(depth)}${f.title}` },
          ...folderOptions(f.children.filter((c) => c.type === 'folder'), except, depth + 1)
        ]
  );
}

export function findNode(nodes: BookmarkNode[], ref: NodeRef): BookmarkNode | null {
  for (const node of nodes) {
    if (node.type === ref.type && node.id === ref.id) return node;
    const inner = node.type === 'folder' ? findNode(node.children, ref) : null;
    if (inner) return inner;
  }
  return null;
}

/** Bỏ dấu tiếng Việt để "duc ba" tìm được "Đức Bà". */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
}

export function searchBookmarks(nodes: BookmarkNode[], query: string): BookmarkItem[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const all = (list: BookmarkNode[]): BookmarkItem[] => list.flatMap((n) => (n.type === 'folder' ? all(n.children) : [n]));
  return all(nodes).filter((b) => {
    const text = normalize(`${b.title} ${b.url}`);
    return words.every((w) => text.includes(w));
  });
}
