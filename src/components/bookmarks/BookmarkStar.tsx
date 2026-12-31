import { Star } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLibrary } from '../../hooks/useLibrary';
import { useOverlay } from '../../hooks/useOverlay';
import { useActiveTab, useBrowserStore } from '../../stores/browser-store';
import { SECONDARY } from '../sidebar/PanelParts';
import { BookmarkEditor } from './BookmarkEditor';
import { findNode } from './folders';

/** Nút ngôi sao trong thanh địa chỉ: lưu ngay, rồi mở khung để đổi tên hoặc chọn thư mục. */
export function BookmarkStar() {
  const tab = useActiveTab();
  const bookmarkId = useBrowserStore((s) => s.bookmarkId);
  const [editing, setEditing] = useState<number | null>(null);
  const close = useCallback(() => setEditing(null), []);
  const finish = useCallback((): void => {
    close();
    void window.webcrm.command('focus-page');
  }, [close]);

  const open = useCallback((): void => {
    void window.webcrm.bookmarks.addCurrent().then(setEditing);
  }, []);
  useEffect(() => window.webcrm.onUiEvent((event) => {
    if (event === 'edit-bookmark') open();
  }), [open]);
  useEffect(close, [tab?.id, tab?.url, close]);

  if (!tab || !/^https?:/.test(tab.url) || tab.error) return null;
  const label = bookmarkId === null ? 'Lưu vào dấu trang' : 'Sửa dấu trang';
  return (
    <>
      <button type="button" title={label} aria-label={label} onClick={open} className="-mr-2 grid size-7 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-blue-600/10 dark:text-slate-300">
        <Star className={`size-4 ${bookmarkId === null ? '' : 'fill-blue-600 text-blue-600 dark:fill-blue-400 dark:text-blue-400'}`} aria-hidden />
      </button>
      {editing !== null && <Popover id={editing} onClose={finish} />}
    </>
  );
}

function Popover({ id, onClose }: { id: number; onClose: () => void }) {
  useOverlay(true);
  const load = useCallback(() => window.webcrm.bookmarks.tree(), []);
  const tree = useLibrary('bookmarks', load);
  const bookmark = tree && findNode(tree, { type: 'bookmark', id });
  const remove = (): void => {
    void window.webcrm.bookmarks.remove({ type: 'bookmark', id }).then(onClose);
  };
  return (
    <>
      <div className="fixed inset-0 z-20" onMouseDown={onClose} />
      <div role="dialog" aria-label="Sửa dấu trang" className="absolute top-11 right-0 z-30 w-80 rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
        <h2 className="mb-2 text-sm font-semibold">Đã lưu vào dấu trang</h2>
        {tree && bookmark?.type === 'bookmark' && (
          <BookmarkEditor
            bookmark={bookmark}
            tree={tree}
            onClose={onClose}
            extra={<button type="button" className={`${SECONDARY} mr-auto text-red-700 dark:text-red-400`} onClick={remove}>Xóa</button>}
          />
        )}
      </div>
    </>
  );
}
