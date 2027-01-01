import { Check, ChevronRight, CloudDownload, FileUp, Globe, LoaderCircle, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { SyncState } from '../../../shared/sync/api';
import type { ImportSource } from '../../../shared/tools';
import { useLibrary } from '../../hooks/useLibrary';
import { useOverlay } from '../../hooks/useOverlay';
import { showSettingsSection } from '../../pages/settings-section';
import { useActiveTab, useBrowserStore } from '../../stores/browser-store';
import { setPreference } from '../../stores/preferences';
import { errorText } from '../../utils/errors';
import { IconButton } from '../browser/IconButton';

const ROW = 'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-blue-600/10 disabled:opacity-60 dark:hover:bg-white/10';
const ICON = 'size-5 shrink-0 text-blue-600 dark:text-blue-400';
const HTML = 'file-html';
const loadSync = (): Promise<SyncState> => window.webcrm.sync.state();

/** Nút cạnh trợ lý AI: chọn một trình duyệt trên máy là dấu trang của nó hiện trên thanh. */
export function BookmarkSourcesButton() {
  const tab = useActiveTab();
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  const [open, setOpen] = useState(false);
  const close = useCallback((): void => {
    setOpen(false);
    void window.webcrm.command('focus-page');
  }, []);
  useEffect(() => setOpen(false), [tab?.id, tab?.url]);
  if (isPrivate) return null;
  return (
    <div className="no-drag relative shrink-0 max-[40rem]:hidden">
      <button
        type="button" title="Đồng bộ dấu trang từ Edge, Chrome, Cốc Cốc…" aria-label="Đồng bộ dấu trang" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-[0.8125rem] font-medium whitespace-nowrap text-slate-700 hover:bg-blue-600/10 active:bg-blue-600/20 dark:text-slate-200 dark:hover:bg-white/10"
      >
        <CloudDownload className="size-[1.125rem]" aria-hidden />
        <span className="max-[60rem]:hidden">Đồng bộ</span>
      </button>
      {open && <Popover onClose={close} />}
    </div>
  );
}

function Popover({ onClose }: { onClose: () => void }) {
  useOverlay(true);
  const sync = useLibrary('sync', loadSync);
  const [sources, setSources] = useState<ImportSource[] | null>(null);
  const [working, setWorking] = useState('');
  const [done, setDone] = useState<string[]>([]);
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);
  const { tools, bookmarks } = window.webcrm;

  useEffect(() => void tools.importSources().then(setSources, () => setSources([])), [tools]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const take = (id: string, work: () => Promise<string | null>): void => {
    setWorking(id);
    setResult(null);
    work().then((text) => {
      if (text === null) return;
      setDone((ids) => [...ids, id]);
      setResult({ text, failed: false });
      // Người dùng chọn để thấy dấu trang, nên thanh đang ẩn thì hiện ra.
      void setPreference('bookmarks.showBar', true);
    }).catch((reason: unknown) => setResult({ text: errorText(reason), failed: true })).finally(() => setWorking(''));
  };
  const mark = (id: string) => working === id
    ? <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden />
    : done.includes(id) && <Check className="size-4 shrink-0 text-green-700 dark:text-green-400" aria-label="Đã lấy" />;

  return (
    <>
      <div className="fixed inset-0 z-20" onMouseDown={onClose} />
      <div role="dialog" aria-label="Đồng bộ dấu trang" className="absolute top-10 right-0 z-30 max-h-[80vh] w-88 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
        <header className="flex items-start gap-2 pl-3">
          <div className="flex-1 py-1.5">
            <h2 className="text-sm font-semibold">Hiện dấu trang của trình duyệt nào?</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">Bấm vào trình duyệt của bạn, dấu trang sẽ hiện trên thanh.</p>
          </div>
          <IconButton icon={X} label="Đóng bảng đồng bộ" onClick={onClose} />
        </header>
        {result && <p role={result.failed ? 'alert' : 'status'} className={`mx-3 my-1 text-sm ${result.failed ? 'text-red-700 dark:text-red-400' : 'text-green-800 dark:text-green-300'}`}>{result.text}</p>}
        {sources?.length === 0 && <p className="px-3 py-2 text-sm">Không thấy Edge, Chrome, Cốc Cốc hay Brave trên máy này.</p>}
        {sources?.map(({ id, label, email }) => (
          <button key={id} type="button" className={ROW} disabled={working !== ''} onClick={() => take(id, () => tools.importFrom(id))}>
            <Globe className={ICON} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{label}</span>
              {email && <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{email}</span>}
            </span>
            {mark(id)}
          </button>
        ))}
        <button type="button" className={ROW} disabled={working !== ''} onClick={() => take(HTML, () => bookmarks.importHtml())}>
          <FileUp className={ICON} aria-hidden />
          <span className="min-w-0 flex-1">
            Firefox, Safari hoặc máy khác
            <span className="block text-xs text-slate-600 dark:text-slate-400">Chọn file dấu trang HTML đã xuất từ đó</span>
          </span>
          {mark(HTML)}
        </button>
        <button type="button" className={`${ROW} mt-1 border-t border-slate-200 dark:border-white/10`} onClick={() => { onClose(); showSettingsSection('sync'); }}>
          <span className="min-w-0 flex-1 truncate">{sync?.email ? `Đã đăng nhập ${sync.email}` : 'Đăng nhập để dùng trên máy khác'}</span>
          <ChevronRight className="size-4 shrink-0" aria-hidden />
        </button>
      </div>
    </>
  );
}
