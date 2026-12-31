import { useState, type FormEvent, type ReactNode } from 'react';
import type { BookmarkItem, FolderItem } from '../../../shared/library';
import { errorText } from '../../utils/errors';
import { FIELD, PRIMARY, SECONDARY } from '../sidebar/PanelParts';
import { folderOptions } from './folders';

interface Props {
  bookmark: BookmarkItem;
  tree: FolderItem[];
  onClose: () => void;
  /** Nút thêm ở bên trái hàng nút. */
  extra?: ReactNode;
}

export function BookmarkEditor({ bookmark, tree, onClose, extra }: Props) {
  const [title, setTitle] = useState(bookmark.title);
  const [url, setUrl] = useState(bookmark.url);
  const [folderId, setFolderId] = useState(bookmark.folderId);
  const [error, setError] = useState('');

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    try {
      await window.webcrm.bookmarks.update(bookmark.id, { title, url: url.trim(), folderId });
      onClose();
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  return (
    <form
      onSubmit={(e) => void save(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      className="space-y-2"
    >
      <label className="block text-xs text-slate-600 dark:text-slate-300">
        Tên
        <input autoFocus className={`${FIELD} mt-1`} maxLength={1000} value={title} onFocus={(e) => e.target.select()} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="block text-xs text-slate-600 dark:text-slate-300">
        Địa chỉ
        <input className={`${FIELD} mt-1`} spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} />
      </label>
      <label className="block text-xs text-slate-600 dark:text-slate-300">
        Thư mục
        <select className={`${FIELD} mt-1`} value={folderId} onChange={(e) => setFolderId(Number(e.target.value))}>
          {folderOptions(tree).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      <div className="flex justify-end gap-1 pt-1">
        {extra}
        <button type="button" className={SECONDARY} onClick={onClose}>Hủy</button>
        <button type="submit" className={PRIMARY}>Lưu</button>
      </div>
    </form>
  );
}
