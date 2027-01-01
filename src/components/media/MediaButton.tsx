import { ChevronDown, Clapperboard, Download, LoaderCircle, Music, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { MediaItem, MediaList, MediaOption } from '../../../shared/media';
import { useOverlay } from '../../hooks/useOverlay';
import { useActiveTab, useBrowserStore } from '../../stores/browser-store';
import { showPanel } from '../../stores/panel-store';
import { errorText } from '../../utils/errors';
import { formatBytes } from '../../utils/format';
import { IconButton } from '../browser/IconButton';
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
  const [opened, setOpened] = useState(0);
  /** Dòng đã bấm, đang chờ cài xong bộ tải hoặc chờ máy chủ trả lời. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const { media } = window.webcrm;
  const ready = tools.status === 'ready';
  const canInstall = tools.status === 'missing' && !tools.error;

  useEffect(() => {
    let current = true;
    const show = (value: MediaList): void => { if (current) setList(value); };
    const fail = (reason: unknown): void => { if (current) setError(errorText(reason)); };
    setSearching(true);
    // Hiện ngay phần biết được từ trang, rồi thay bằng danh sách đầy đủ.
    void media.list().then((first) => {
      show(first);
      return ready && !first.complete ? media.analyze().then((full) => show(full.items.length || !first.items.length ? full : { ...first, problem: full.problem })) : undefined;
    }).catch(fail).finally(() => { if (current) setSearching(false); });
    return () => { current = false; };
  }, [media, ready]);

  // Lần đầu dùng: tự cài, người dùng không phải bấm thêm.
  useEffect(() => { if (canInstall) void media.install(); }, [media, canInstall]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const download = (option: MediaOption): void => {
    setError('');
    setWaiting(option.id);
    media.download(option.id).then(() => {
      onClose();
      showPanel('downloads');
    }).catch((reason: unknown) => setError(errorText(reason))).finally(() => setWaiting(null));
  };

  const items = list?.items ?? [];
  return (
    <>
      <div className="fixed inset-0 z-20" onMouseDown={onClose} />
      <div role="dialog" aria-label="Tải video" className="absolute top-10 right-0 z-30 flex max-h-[80vh] w-[26rem] flex-col rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
        <header className="flex items-center gap-2 border-b border-slate-200 py-2 pr-2 pl-4 dark:border-white/10">
          <Download className="size-4 text-blue-600 dark:text-blue-400" aria-hidden />
          <h2 className="flex-1 text-sm font-semibold">Tải video và âm thanh</h2>
          <IconButton icon={X} label="Đóng bảng tải video" onClick={onClose} />
        </header>
        <div className="min-h-0 overflow-y-auto p-4">
          {items.length > 0 && <p className="text-sm">Tìm thấy <b>{items.length}</b> video, âm thanh. Bấm vào một dòng để tải.</p>}
          {(tools.status === 'missing' || tools.status === 'installing') && !list?.problem && (
            <div className="mt-3 rounded-xl bg-blue-50 p-3 text-sm dark:bg-white/5">
              {tools.error ? (
                <>
                  <p role="alert" className="text-red-700 dark:text-red-400">{tools.error}</p>
                  <button type="button" className={`${PRIMARY} mt-2`} onClick={() => void media.install()}>Cài lại bộ tải video</button>
                </>
              ) : (
                <>
                  <p>Đang cài bộ tải video{tools.bytes > 0 ? `, khoảng ${formatBytes(tools.bytes)}` : ''}… {Math.round(tools.progress * 100)}%</p>
                  <div role="progressbar" aria-label="Cài bộ tải video" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(tools.progress * 100)} className="mt-2 h-1 overflow-hidden rounded-full bg-slate-500/20">
                    <div className="h-full rounded-full bg-blue-600 dark:bg-blue-400" style={{ width: `${tools.progress * 100}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">Chỉ cài một lần. Gồm yt-dlp và ffmpeg, lấy từ GitHub.{items.length > 0 && ' Bạn chọn ngay cũng được, WebCRM sẽ tải khi cài xong.'}</p>
                </>
              )}
            </div>
          )}
          {items.map((item, i) => <Item key={item.id} item={item} open={opened === i} waiting={waiting} onToggle={() => setOpened(opened === i ? -1 : i)} onPick={download} />)}
          {searching && (ready || !list) && (
            <p role="status" className="mt-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
              {items.length ? 'Đang tìm thêm chất lượng…' : 'Đang tìm video và âm thanh…'}
            </p>
          )}
          {!searching && list?.problem && <p className="mt-3 text-sm">{list.problem}</p>}
          {!searching && !ready && !items.length && !list?.problem && tools.status === 'unsupported' && <p className="mt-3 text-sm">Không tìm thấy file video tải thẳng được trên trang này.</p>}
          {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">{error}</p>}
          <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">Chỉ tải nội dung bạn có quyền dùng.</p>
        </div>
      </div>
    </>
  );
}

function duration(seconds: number): string {
  const parts = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60];
  return (parts[0] ? parts : parts.slice(1)).map((n, i) => (i ? String(n).padStart(2, '0') : n)).join(':');
}

const GROUPS = [['video', 'Video', Clapperboard], ['audio', 'Âm thanh', Music]] as const;

function Item({ item, open, waiting, onToggle, onPick }: { item: MediaItem; open: boolean; waiting: string | null; onToggle: () => void; onPick: (option: MediaOption) => void }) {
  const Icon = item.options.some((o) => o.kind === 'video') ? Clapperboard : Music;
  return (
    <section className={`mt-3 overflow-hidden rounded-xl border-2 ${open ? 'border-blue-600 dark:border-blue-400' : 'border-slate-200 dark:border-white/10'}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-3 p-2.5 text-left hover:bg-slate-500/5">
        <span className="grid h-13 w-23 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-500/10">
          {item.image ? <img src={item.image} alt="" className="size-full object-cover" draggable={false} /> : <Icon className="size-5 text-slate-500 dark:text-slate-400" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-medium" title={item.title}>{item.title}</span>
          {item.seconds !== null && <span className="text-xs text-slate-600 tabular-nums dark:text-slate-400">{duration(item.seconds)}</span>}
        </span>
        <ChevronDown className={`size-4 shrink-0 text-slate-500 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && GROUPS.map(([kind, title, GroupIcon]) => {
        const options = item.options.filter((o) => o.kind === kind);
        return options.length > 0 && (
          <div key={kind} className="border-t border-slate-200 px-1.5 py-1.5 dark:border-white/10">
            <h3 className="flex items-center gap-2 px-2 py-1 text-xs font-semibold text-slate-500 uppercase dark:text-slate-400"><GroupIcon className="size-4" aria-hidden />{title}</h3>
            <ul>{options.map((option) => <li key={option.id}><Choice option={option} waiting={waiting === option.id} disabled={waiting !== null} onPick={onPick} /></li>)}</ul>
          </div>
        );
      })}
    </section>
  );
}

/** Tên dễ hiểu đứng trước con số, như "HD" cho 720p. */
function qualityOf({ kind, label }: MediaOption): [name: string, number: string] {
  const lines = /^(\d+)p$/.exec(label)?.[1];
  if (lines) {
    const n = Number(lines);
    const name = n >= 2160 ? '4K' : n >= 1440 ? '2K' : n >= 1080 ? 'Full HD' : n >= 720 ? 'HD' : n >= 480 ? 'Khá' : n >= 360 ? 'Trung bình' : n >= 240 ? 'Thấp' : 'Điện thoại';
    return [name, label];
  }
  const rate = kind === 'audio' ? /^MP3 (\d+ kbps)$/.exec(label)?.[1] : undefined;
  return rate ? [parseInt(rate) >= 192 ? 'Cao' : 'Trung bình', rate] : [label, ''];
}

function Choice({ option, waiting, disabled, onPick }: { option: MediaOption; waiting: boolean; disabled: boolean; onPick: (option: MediaOption) => void }) {
  const [name, number] = qualityOf(option);
  const Icon = waiting ? LoaderCircle : Download;
  return (
    <button
      type="button" disabled={disabled} onClick={() => onPick(option)} aria-label={`Tải ${option.label}${option.label.includes(option.detail) ? '' : ` ${option.detail}`}`}
      className="grid h-9 w-full grid-cols-[1fr_4.5rem_3rem_5.5rem_1rem] items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-blue-600 hover:text-white disabled:opacity-60 dark:hover:bg-blue-600"
    >
      <span className="truncate font-medium">{name}</span>
      <span className="text-xs tabular-nums">{number}</span>
      <span className="text-xs">.{option.detail.toLowerCase()}</span>
      <span className="text-right text-xs tabular-nums">{option.bytes > 0 ? `${option.approximate ? '~' : ''}${formatBytes(option.bytes)}` : ''}</span>
      <Icon className={`size-4 ${waiting ? 'animate-spin' : ''}`} aria-hidden />
    </button>
  );
}
