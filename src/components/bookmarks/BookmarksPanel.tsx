import { ArrowDownAZ, Bookmark, ChevronDown, ChevronRight, Folder, FolderPlus, Globe, Pencil, Trash2, Upload, Download } from 'lucide-react';
import { useCallback, useRef, useState, type DragEvent, type FormEvent } from 'react';
import type { BookmarkNode, FolderItem, NodeRef } from '../../../shared/library';
import { useLibrary } from '../../hooks/useLibrary';
import { editNode, usePanelStore } from '../../stores/panel-store';
import { errorText } from '../../utils/errors';
import { IconButton } from '../browser/IconButton';
import { EmptyState, FIELD, PRIMARY, RowButton, SearchField, SECONDARY } from '../sidebar/PanelParts';
import { BookmarkEditor } from './BookmarkEditor';
import { findNode, folderOptions, searchBookmarks } from './folders';

type Zone = 'before' | 'inside' | 'after';
interface DropTarget {
  key: string;
  zone: Zone;
}

const keyOf = (node: NodeRef): string => `${node.type}:${node.id}`;

export function BookmarksPanel() {
  const load = useCallback(() => window.webcrm.bookmarks.tree(), []);
  const tree = useLibrary('bookmarks', load);
  const editing = usePanelStore((s) => s.editing);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set());
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const dragged = useRef<BookmarkNode | null>(null);
  const { bookmarks, navigate } = window.webcrm;

  if (!tree) return null;
  // Thư mục đang chọn có thể vừa bị xóa: quay về thanh dấu trang.
  const selectedFolder = selected !== null && findNode(tree, { type: 'folder', id: selected }) ? selected : tree[0]!.id;

  const run = async (work: Promise<unknown>): Promise<void> => {
    try {
      const result = await work;
      setMessage(typeof result === 'string' ? { text: result, error: false } : null);
    } catch (reason) {
      setMessage({ text: errorText(reason), error: true });
    }
  };

  const addFolder = async (): Promise<void> => {
    setQuery('');
    try {
      const id = await bookmarks.createFolder('Thư mục mới', selectedFolder);
      setClosed((s) => new Set([...s].filter((x) => x !== selectedFolder)));
      editNode({ type: 'folder', id });
    } catch (reason) {
      setMessage({ text: errorText(reason), error: true });
    }
  };

  const toggle = (id: number): void =>
    setClosed((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));

  const zoneAt = (event: DragEvent<HTMLElement>, node: BookmarkNode): Zone => {
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientY - top) / height;
    if (node.type === 'folder') return node.isRoot || (ratio > 0.25 && ratio < 0.75) ? 'inside' : ratio <= 0.25 ? 'before' : 'after';
    return ratio < 0.5 ? 'before' : 'after';
  };

  const dropOn = (event: DragEvent<HTMLElement>, node: BookmarkNode, parent: FolderItem | null): void => {
    event.preventDefault();
    const moving = dragged.current;
    const zone = zoneAt(event, node);
    dragged.current = null;
    setDrop(null);
    if (!moving || keyOf(moving) === keyOf(node)) return;
    if (zone === 'inside' && node.type === 'folder') return void run(bookmarks.move(moving, node.id));
    if (!parent) return;
    // Vị trí được tính trên danh sách đã bỏ mục đang kéo.
    const siblings = parent.children.filter((c) => keyOf(c) !== keyOf(moving));
    const index = siblings.findIndex((c) => keyOf(c) === keyOf(node)) + (zone === 'after' ? 1 : 0);
    void run(bookmarks.move(moving, parent.id, index));
  };

  const row = (node: BookmarkNode, parent: FolderItem | null, depth: number) => {
    const key = keyOf(node);
    if (editing && keyOf(editing) === key) {
      return (
        <li key={key} className="mx-2 my-1 rounded-xl border border-blue-500/50 bg-white p-3 dark:bg-slate-800">
          {node.type === 'bookmark'
            ? <BookmarkEditor bookmark={node} tree={tree} onClose={() => editNode(null)} />
            : <FolderEditor folder={node} tree={tree} />}
        </li>
      );
    }
    const isFolder = node.type === 'folder';
    const isOpen = isFolder && !closed.has(node.id);
    const zone = drop?.key === key ? drop.zone : null;
    return (
      <li key={key}>
        <div
          draggable={!(isFolder && node.isRoot)}
          onDragStart={(e) => {
            dragged.current = node;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', node.title);
          }}
          onDragOver={(e) => {
            if (!dragged.current) return;
            e.preventDefault();
            const next = zoneAt(e, node);
            if (drop?.key !== key || drop.zone !== next) setDrop({ key, zone: next });
          }}
          onDragEnd={() => {
            dragged.current = null;
            setDrop(null);
          }}
          onDrop={(e) => dropOn(e, node, parent)}
          className={[
            'group relative flex h-8 items-center gap-1 rounded-lg pr-1 text-sm hover:bg-slate-500/10',
            isFolder && node.id === selectedFolder ? 'bg-blue-600/10 dark:bg-blue-400/15' : '',
            zone === 'inside' ? 'ring-2 ring-blue-500' : '',
            zone === 'before' ? 'shadow-[0_-2px_0_var(--color-blue-500)]' : '',
            zone === 'after' ? 'shadow-[0_2px_0_var(--color-blue-500)]' : ''
          ].join(' ')}
          style={{ paddingLeft: 6 + depth * 16 }}
        >
          <button
            type="button"
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left"
            title={isFolder ? node.title : `${node.title}\n${node.url}`}
            aria-expanded={isFolder ? isOpen : undefined}
            onClick={(e) => {
              if (!isFolder) return void navigate(node.url, e.ctrlKey || e.metaKey);
              if (isOpen && node.id !== selectedFolder) return setSelected(node.id);
              setSelected(node.id);
              toggle(node.id);
            }}
            onAuxClick={(e) => {
              if (e.button === 1 && !isFolder) void navigate(node.url, true);
            }}
          >
            {isFolder ? (
              <>
                {isOpen ? <ChevronDown className="size-3.5 shrink-0" aria-hidden /> : <ChevronRight className="size-3.5 shrink-0" aria-hidden />}
                <Folder className="size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
              </>
            ) : node.icon ? (
              <img src={node.icon} alt="" className="ml-[18px] size-4 shrink-0" draggable={false} />
            ) : (
              <Globe className="ml-[18px] size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />
            )}
            <span className="truncate">{node.title}</span>
          </button>
          {!(isFolder && node.isRoot) && (
            <span className="hidden shrink-0 group-focus-within:flex group-hover:flex">
              <RowButton icon={Pencil} label={`Sửa ${node.title}`} onClick={() => editNode(node)} />
              <RowButton icon={Trash2} label={`Xóa ${node.title}`} onClick={() => void run(bookmarks.remove(node).then(() => undefined))} />
            </span>
          )}
        </div>
        {isFolder && isOpen && node.children.length > 0 && <ul>{node.children.map((c) => row(c, node, depth + 1))}</ul>}
      </li>
    );
  };

  const results = query.trim() ? searchBookmarks(tree, query) : null;
  return (
    <>
      <div className="space-y-2 p-2">
        <SearchField label="Tìm dấu trang" value={query} onChange={setQuery} />
        <div className="flex items-center">
          <IconButton icon={FolderPlus} label="Thư mục mới" onClick={() => void addFolder()} />
          <IconButton icon={ArrowDownAZ} label="Sắp xếp thư mục đang chọn theo tên" onClick={() => void run(bookmarks.sort(selectedFolder))} />
          <span className="flex-1" />
          <IconButton icon={Download} label="Nhập dấu trang từ file HTML" onClick={() => void run(bookmarks.importHtml())} />
          <IconButton icon={Upload} label="Xuất dấu trang ra file HTML" onClick={() => void run(bookmarks.exportHtml())} />
        </div>
        {message && <p role={message.error ? 'alert' : 'status'} className={`px-1 text-sm break-words ${message.error ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-300'}`}>{message.text}</p>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-4">
        {results
          ? results.length > 0
            ? <ul>{results.map((b) => row(b, null, 0))}</ul>
            : <EmptyState icon={Bookmark} text={`Không có dấu trang nào khớp với "${query.trim()}".`} />
          : <ul>{tree.map((f) => row(f, null, 0))}</ul>}
      </div>
    </>
  );
}

function FolderEditor({ folder, tree }: { folder: FolderItem; tree: FolderItem[] }) {
  const [title, setTitle] = useState(folder.title);
  const [parentId, setParentId] = useState(folder.parentId ?? 0);
  const [error, setError] = useState('');
  const { bookmarks } = window.webcrm;
  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    try {
      await bookmarks.renameFolder(folder.id, title);
      if (parentId !== folder.parentId) await bookmarks.move(folder, parentId);
      editNode(null);
    } catch (reason) {
      setError(errorText(reason));
    }
  };
  return (
    <form onSubmit={(e) => void save(e)} onKeyDown={(e) => { if (e.key === 'Escape') editNode(null); }} className="space-y-2">
      <label className="block text-xs text-slate-600 dark:text-slate-300">
        Tên thư mục
        <input autoFocus className={`${FIELD} mt-1`} maxLength={1000} value={title} onFocus={(e) => e.target.select()} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="block text-xs text-slate-600 dark:text-slate-300">
        Nằm trong
        <select className={`${FIELD} mt-1`} value={parentId} onChange={(e) => setParentId(Number(e.target.value))}>
          {folderOptions(tree, folder.id).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      <div className="flex justify-end gap-1 pt-1">
        <button type="button" className={SECONDARY} onClick={() => editNode(null)}>Hủy</button>
        <button type="submit" className={PRIMARY}>Lưu</button>
      </div>
    </form>
  );
}
