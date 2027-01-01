import { ChevronsRight, Folder, Globe } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BookmarkNode, FolderItem } from '../../../shared/library';
import { showSettingsSection } from '../../pages/settings-section';
import { useLibrary } from '../../hooks/useLibrary';
import { IconButton } from '../browser/IconButton';
import { hasPage, markTarget, readPage, savePage, targetAt, useBarDrop } from './bar-drop';

const ITEM = 'no-drag flex h-7 max-w-44 shrink-0 items-center gap-1.5 rounded-md px-2 text-[0.8125rem] text-slate-700 hover:bg-blue-600/10 dark:text-slate-200 dark:hover:bg-white/10';

export function BookmarksBar() {
  const load = useCallback(() => window.webcrm.bookmarks.tree(), []);
  const bar: FolderItem | undefined = useLibrary('bookmarks', load)?.[0];
  const list = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const target = useBarDrop((s) => s.target);
  const { bookmarks, navigate } = window.webcrm;

  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setOverflowing(element.scrollWidth > element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [bar]);

  if (!bar) return <div className="h-8" />;
  const context = (node: BookmarkNode): void => void bookmarks.showMenu({ type: node.type, id: node.id }, 'context');
  const mark = (node: BookmarkNode, i: number): string => {
    if (!target) return ITEM;
    if (target.index === undefined) return node.type === 'folder' && node.id === target.folderId ? `${ITEM} ring-2 ring-blue-500 ring-inset` : ITEM;
    if (target.index === i) return `${ITEM} shadow-[inset_2px_0_0_var(--color-blue-500)]`;
    return i === bar.children.length - 1 && target.index > i ? `${ITEM} shadow-[inset_-2px_0_0_var(--color-blue-500)]` : ITEM;
  };
  return (
    <div
      data-bar-id={bar.id}
      onDragOver={(e) => {
        if (!hasPage(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        markTarget(targetAt(e.clientX, e.clientY));
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) markTarget(null);
      }}
      onDrop={(e) => {
        const page = readPage(e.dataTransfer);
        const place = targetAt(e.clientX, e.clientY);
        markTarget(null);
        if (!hasPage(e.dataTransfer)) return;
        e.preventDefault();
        if (page && place) savePage(page, place);
      }}
      aria-label="Thanh dấu trang" role="toolbar" className={`flex h-8 items-center px-2 pb-1 ${target ? 'bg-blue-600/10 dark:bg-blue-400/15' : ''}`}>
      {bar.children.length === 0 && (
        <span className="px-2 text-xs text-slate-600 dark:text-slate-400">
          Kéo tab hoặc biểu tượng ổ khóa vào đây, hoặc bấm ngôi sao, để lưu trang.
          <button type="button" className="no-drag ml-2 font-medium text-blue-700 hover:underline dark:text-blue-300" onClick={() => showSettingsSection('sync')}>Lấy dấu trang từ trình duyệt khác</button>
        </span>
      )}
      <div ref={list} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
        {bar.children.map((node, i) =>
          node.type === 'folder' ? (
            <button key={`f${node.id}`} type="button" title={node.title} data-bar-item data-folder-id={node.id} className={mark(node, i)} onClick={() => void bookmarks.showMenu(node, 'open')} onContextMenu={() => context(node)}>
              <Folder className="size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
              <span className="truncate">{node.title}</span>
            </button>
          ) : (
            <button
              key={`b${node.id}`}
              type="button"
              title={`${node.title}\n${node.url}`}
              data-bar-item
              className={mark(node, i)}
              onClick={(e) => void navigate(node.url, e.ctrlKey || e.metaKey)}
              onAuxClick={(e) => {
                if (e.button === 1) void navigate(node.url, true);
              }}
              onContextMenu={() => context(node)}
            >
              {node.icon ? <img src={node.icon} alt="" className="size-4 shrink-0" draggable={false} /> : <Globe className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />}
              <span className="truncate">{node.title}</span>
            </button>
          )
        )}
      </div>
      {overflowing && <IconButton icon={ChevronsRight} label="Các dấu trang còn lại" onClick={() => void bookmarks.showMenu({ type: 'folder', id: bar.id }, 'open')} />}
    </div>
  );
}
