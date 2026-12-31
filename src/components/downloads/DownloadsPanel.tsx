import { Download, FileText, FolderOpen, Pause, Play, RotateCw, Trash2, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { DownloadAction, DownloadInfo } from '../../../shared/library';
import { useLibrary } from '../../hooks/useLibrary';
import { errorText } from '../../utils/errors';
import { formatBytes, formatTimeLeft } from '../../utils/format';
import { EmptyState, RowButton, SearchField, SECONDARY } from '../sidebar/PanelParts';

function describe(d: DownloadInfo): string {
  const size = d.totalBytes ? `${formatBytes(d.receivedBytes)} / ${formatBytes(d.totalBytes)}` : formatBytes(d.receivedBytes);
  switch (d.state) {
    case 'completed': return formatBytes(d.totalBytes || d.receivedBytes);
    case 'cancelled': return 'Đã hủy';
    case 'paused': return `Tạm dừng, ${size}`;
    case 'interrupted': return `Bị gián đoạn, ${size}`;
    case 'progressing': {
      const left = d.totalBytes && d.bytesPerSecond ? `, ${formatTimeLeft((d.totalBytes - d.receivedBytes) / d.bytesPerSecond)}` : '';
      return `${size}${d.bytesPerSecond ? `, ${formatBytes(d.bytesPerSecond)}/giây` : ''}${left}`;
    }
  }
}

export function DownloadsPanel() {
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => window.webcrm.downloads.list(query), [query]);
  const data = useLibrary('downloads', load);
  const { downloads } = window.webcrm;
  if (!data) return null;

  const run = (action: DownloadAction, id: number): void => {
    setError('');
    downloads.run(action, id).catch((reason: unknown) => setError(errorText(reason)));
  };

  const row = (d: DownloadInfo) => {
    const active = d.state === 'progressing' || d.state === 'paused';
    const percent = d.totalBytes ? Math.min(100, (d.receivedBytes / d.totalBytes) * 100) : null;
    return (
      <li key={d.id} data-download={d.fileName} data-state={d.state} className="rounded-lg px-2 py-2 hover:bg-slate-500/10">
        <div className="flex items-center gap-2">
          <FileText className="size-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
          <button type="button" disabled={d.state !== 'completed'} title={d.fileName} onClick={() => run('open', d.id)} className="min-w-0 flex-1 text-left enabled:hover:underline">
            <span className={`block truncate text-sm ${d.state === 'cancelled' ? 'text-slate-500 line-through dark:text-slate-400' : ''}`}>{d.fileName}</span>
          </button>
          {d.state === 'progressing' && <RowButton icon={Pause} label={`Tạm dừng ${d.fileName}`} onClick={() => run('pause', d.id)} />}
          {(d.state === 'paused' || d.state === 'interrupted') && <RowButton icon={Play} label={`Tiếp tục ${d.fileName}`} onClick={() => run('resume', d.id)} />}
          {(active || d.state === 'interrupted') && <RowButton icon={X} label={`Hủy tải ${d.fileName}`} onClick={() => run('cancel', d.id)} />}
          {d.state === 'cancelled' && <RowButton icon={RotateCw} label={`Tải lại ${d.fileName}`} onClick={() => run('retry', d.id)} />}
          {d.state === 'completed' && <RowButton icon={FolderOpen} label={`Mở thư mục chứa ${d.fileName}`} onClick={() => run('show', d.id)} />}
          {!active && <RowButton icon={Trash2} label={`Bỏ ${d.fileName} khỏi danh sách`} onClick={() => run('remove', d.id)} />}
        </div>
        {active && (
          <div role="progressbar" aria-label={d.fileName} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent === null ? undefined : Math.round(percent)} className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-500/20">
            <div className={`h-full rounded-full bg-blue-600 dark:bg-blue-400 ${percent === null ? 'w-1/3 animate-pulse' : ''}`} style={percent === null ? undefined : { width: `${percent}%` }} />
          </div>
        )}
        <p className="mt-1 truncate text-xs text-slate-600 tabular-nums dark:text-slate-400">{[describe(d), d.host].filter(Boolean).join(' · ')}</p>
      </li>
    );
  };

  return (
    <>
      <div className="space-y-2 p-2">
        <SearchField label="Tìm file đã tải" value={query} onChange={setQuery} />
        {error && <p role="alert" className="px-1 text-sm text-red-700 dark:text-red-400">{error}</p>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1">
        {data.items.length === 0
          ? <EmptyState icon={Download} text={query.trim() ? `Không có file nào khớp với "${query.trim()}".` : 'Các file bạn tải sẽ hiện ở đây.'} />
          : <ul>{data.items.map(row)}</ul>}
      </div>
      <div className="space-y-2 border-t border-slate-200 p-3 text-sm dark:border-white/10">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate" title={data.directory}>Lưu vào: {data.directory}</span>
          <button type="button" className={`${SECONDARY} shrink-0 text-blue-700 dark:text-blue-300`} onClick={() => void downloads.chooseDirectory()}>Đổi</button>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="accent-blue-600" checked={data.askBeforeSave} onChange={(e) => void downloads.setAsk(e.target.checked)} />
          Hỏi nơi lưu trước khi tải
        </label>
        {data.items.some((d) => d.state !== 'progressing' && d.state !== 'paused') && (
          <button type="button" className={`${SECONDARY} -ml-3`} onClick={() => void downloads.clearFinished()}>Dọn danh sách</button>
        )}
      </div>
    </>
  );
}
