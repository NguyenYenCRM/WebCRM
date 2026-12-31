import { useState, type FormEvent } from 'react';
import type { ShortcutItem } from '../../../shared/settings';
import { errorText } from '../../utils/errors';
import { Dialog } from '../browser/Dialog';
import { FIELD, PRIMARY, SECONDARY } from '../sidebar/PanelParts';

export function ShortcutDialog({ shortcut, onClose }: { shortcut: ShortcutItem | null; onClose: () => void }) {
  const [title, setTitle] = useState(shortcut?.title ?? '');
  const [url, setUrl] = useState(shortcut?.url ?? '');
  const [error, setError] = useState('');
  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    try {
      await window.webcrm.newTab.saveShortcut(shortcut?.id ?? null, title, url);
      onClose();
    } catch (reason) {
      setError(errorText(reason));
    }
  };
  return (
    <Dialog title={shortcut ? 'Sửa lối tắt' : 'Thêm lối tắt'} onClose={onClose}>
      <form onSubmit={(e) => void save(e)} className="mt-4 space-y-3">
        <label className="block text-sm">Địa chỉ<input className={`${FIELD} mt-1`} autoFocus placeholder="vatican.va" maxLength={2000} value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        <label className="block text-sm">Tên (có thể để trống)<input className={`${FIELD} mt-1`} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={SECONDARY} onClick={onClose}>Hủy</button>
          <button type="submit" className={PRIMARY}>Lưu</button>
        </div>
      </form>
    </Dialog>
  );
}
