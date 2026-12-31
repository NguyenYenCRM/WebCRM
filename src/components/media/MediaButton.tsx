import { Clapperboard, Download, LoaderCircle, Music } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { MediaItem, MediaList, MediaOption } from '../../../shared/media';
import { useOverlay } from '../../hooks/useOverlay';
import { useActiveTab, useBrowserStore } from '../../stores/browser-store';
import { showPanel } from '../../stores/panel-store';
import { errorText } from '../../utils/errors';
import { formatBytes } from '../../utils/format';
import { PRIMARY } from '../sidebar/PanelParts';

/** Hiện cạnh thanh địa chỉ khi trang đang mở có video hoặc âm thanh. */
export function MediaButton() {
  const tab = useActiveTab();
  const found = useBrowserStore((s) => s.media.found);
  const [open, setOpen] = useState(false);
  const close = useCallback((): void => {
    setOpen(false);
    void window.webcrm.command('focus-page');
  }, []);
  useEffect(() => setOpen(false), [tab?.id, tab?.url]);
  if (!found) return null;
  return (
    <div className="no-drag relative shrink-0">
      <button
        type="button" title="Tải video hoặc âm thanh của trang này" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 text-[0.8125rem] font-medium whitespace-nowrap text-white hover:bg-blue-700"
      >
        <Clapperboard className="size-4" aria-hidden />
        Tải video
      </button>
      {open && <Popover onClose={close} />}
    </div>
  );
}

function Popover({ onClose }: { onClose: () => void }) {
  useOverlay(true);
  const tools = useBrowserStore((s) => s.media.tools);
  const [list, setList] = useState<MediaList | null>(null);
  const [searching, setSearching] = useState(true);
  const [error, setError] = useState('');
  const { media } = window.webcrm;
  const ready = tools.status === 'ready';

  useEffect(() => {
    let current = true;
    const show = (value: MediaList): void => { if (current) setList(value); };
    const fail = (reason: unknown): void => { if (current) setError(errorText(reason)); };
    setSearching(true);
    // Hiện ngay phần biết được từ trang, rồi thay bằng danh sách đầy đủ.
    void media.list().then(show).then(() => (ready ? media.analyze().then(show) : undefined)).catch(fail).finally(() => { if (current) setSearching(false); });
    return () => { current = false; };
  }, [media, ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const download = (option: MediaOption): void => {
    setError('');
    media.download(option.id).then(() => {
      onClose();
      showPanel('downloads');
    }).catch((reason: unknown) => setError(errorText(reason)));
  };

  return (
    <>
      <div className="fixed inset-0 z-20" onMouseDown={onClose} />
      <div role="dialog" aria-label="Tải video" className="absolute top-10 right-0 z-30 flex max-h-[70vh] w-96 flex-col overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
        <h2 className="text-sm font-semibold">Tải video và âm thanh</h2>
        {list?.items.map((item) => <Item key={item.id} item={item} busy={searching && ready} onPick={download} />)}
        {searching && (ready || !list) && (
          <p role="status" className="mt-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <LoaderCircle className="size-4 animate-spin" aria-hidden />
            Đang tìm các độ phân giải…
          </p>
        )}
        {!searching && list?.problem && <p className="mt-3 text-sm">{list.problem}</p>}
        {!searching && !ready && !list?.items.length && !list?.problem && tools.status === 'unsupported' && <p className="mt-3 text-sm">Không tìm thấy file video tải thẳng được trên trang này.</p>}
        {(tools.status === 'missing' || tools.status === 'installing') && !list?.problem && (
          <div className="mt-3 rounded-xl bg-blue-50 p-3 text-sm dark:bg-white/5">
            {tools.status === 'installing' ? (
              <>
                <p>Đang cài bộ tải video… {Math.round(tools.progress * 100)}%</p>
                <div role="progressbar" aria-label="Cài bộ tải video" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(tools.progress * 100)} className="mt-2 h-1 overflow-hidden rounded-full bg-slate-500/20">
                  <div className="h-full rounded-full bg-blue-600 dark:bg-blue-400" style={{ width: `${tools.progress * 100}%` }} />
                </div>
              </>
            ) : (
              <>
                <p>Để chọn độ phân giải và tải MP3, WebCRM cần cài thêm bộ tải video, khoảng {formatBytes(tools.bytes)}, chỉ một lần. Bộ này gồm yt-dlp và ffmpeg, lấy từ GitHub.</p>
                {tools.error && <p role="alert" className="mt-2 text-red-700 dark:text-red-400">{tools.error}</p>}
                <button type="button" className={`${PRIMARY} mt-2`} onClick={() => void media.install()}>Cài bộ tải video</button>
              </>
            )}
          </div>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">{error}</p>}
        <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">Chỉ tải nội dung bạn có quyền dùng.</p>
      </div>
    </>
  );
}

function duration(seconds: number): string {
  const parts = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60];
  return (parts[0] ? parts : parts.slice(1)).map((n, i) => (i ? String(n).padStart(2, '0') : n)).join(':');
}

function Item({ item, busy, onPick }: { item: MediaItem; busy: boolean; onPick: (option: MediaOption) => void }) {
  return (
    <section className="mt-3">
      <h3 className="truncate text-sm" title={item.title}>{item.title}</h3>
      {item.seconds !== null && <p className="text-xs text-slate-600 tabular-nums dark:text-slate-400">{duration(item.seconds)}</p>}
      <ul className="mt-1">
        {item.options.map((option) => (
          <li key={option.id}>
            <button type="button" disabled={busy} onClick={() => onPick(option)} aria-label={`Tải ${option.label}${option.kind === 'video' ? ` ${option.detail}` : ''}`} className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-blue-600/10 disabled:opacity-60 dark:hover:bg-white/10">
              {option.kind === 'video' ? <Clapperboard className="size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden /> : <Music className="size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />}
              <span className="font-medium">{option.label}</span>
              {!option.label.startsWith(option.detail) && <span className="text-xs text-slate-600 dark:text-slate-400">{option.detail}</span>}
              {option.bytes > 0 && <span className="ml-auto text-xs text-slate-600 tabular-nums dark:text-slate-400">{option.approximate ? 'khoảng ' : ''}{formatBytes(option.bytes)}</span>}
              <Download className={`size-4 shrink-0 text-slate-500 ${option.bytes > 0 ? '' : 'ml-auto'}`} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
