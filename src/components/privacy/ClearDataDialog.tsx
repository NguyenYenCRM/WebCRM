import { useState, type FormEvent } from 'react';
import type { HistoryRange } from '../../../shared/library';
import { DATA_KINDS, type DataKind } from '../../../shared/privacy';
import { useBrowserStore } from '../../stores/browser-store';
import { errorText } from '../../utils/errors';
import { HISTORY_RANGE_LABELS } from '../../utils/format';
import { Dialog } from '../browser/Dialog';

const KINDS: Record<DataKind, [string, string]> = {
  history: ['Lịch sử duyệt web', 'Chọn "Từ trước đến nay" sẽ xóa cả danh sách tab vừa đóng.'],
  downloads: ['Danh sách tải xuống', 'File đã tải vẫn còn trên máy.'],
  cookies: ['Cookie và dữ liệu website', 'Bạn sẽ bị đăng xuất khỏi mọi website. Luôn xóa toàn bộ.'],
  cache: ['Bộ nhớ đệm', 'Hình ảnh và file lưu tạm. Luôn xóa toàn bộ.'],
  permissions: ['Quyền của website', 'Mọi website phải hỏi lại từ đầu.'],
  passwords: ['Mật khẩu đã lưu', 'Xóa toàn bộ mật khẩu WebCRM đang giữ trong hồ sơ này.']
};

export function ClearDataDialog({ onClose }: { onClose: () => void }) {
  const profile = useBrowserStore((s) => s.profile.name);
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  const [kinds, setKinds] = useState<DataKind[]>(['history', 'cookies', 'cache']);
  const [range, setRange] = useState<HistoryRange>('all');
  const [status, setStatus] = useState<'ready' | 'busy' | 'done'>('ready');
  const [error, setError] = useState('');
  const available = DATA_KINDS.filter((k) => !(isPrivate && (k === 'history' || k === 'passwords')));
  const chosen = kinds.filter((k) => available.includes(k));

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setStatus('busy');
    try {
      await window.webcrm.privacy.clear(chosen, range);
      setError('');
      setStatus('done');
    } catch (reason) {
      setError(errorText(reason));
      setStatus('ready');
    }
  };

  return (
    <Dialog title="Xóa dữ liệu duyệt web" onClose={onClose}>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {isPrivate ? 'Chỉ áp dụng cho phiên riêng tư đang mở.' : `Chỉ áp dụng cho hồ sơ "${profile}". Không khôi phục lại được.`}
      </p>
      <form onSubmit={(e) => void submit(e)} className="mt-4">
        <ul className="space-y-3">
          {available.map((kind) => (
            <li key={kind} className="flex items-start gap-3">
              <input
                id={`xoa-${kind}`}
                type="checkbox"
                className="mt-1 size-4 accent-blue-600"
                checked={kinds.includes(kind)}
                onChange={(e) => { setKinds(e.target.checked ? [...kinds, kind] : kinds.filter((k) => k !== kind)); setStatus('ready'); }}
              />
              <span className="flex-1">
                <label htmlFor={`xoa-${kind}`} className="block text-sm font-medium">{KINDS[kind][0]}</label>
                <span className="block text-xs text-slate-600 dark:text-slate-400">{KINDS[kind][1]}</span>
              </span>
              {kind === 'history' && (
                <select aria-label="Khoảng thời gian của lịch sử" value={range} onChange={(e) => { setRange(e.target.value as HistoryRange); setStatus('ready'); }} className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-900">
                  {HISTORY_RANGE_LABELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              )}
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">{error}</p>}
        <div className="mt-5 flex items-center justify-end gap-3">
          {status === 'done' && <span role="status" className="mr-auto text-sm text-green-700 dark:text-green-400">Đã xóa xong.</span>}
          <button type="submit" disabled={status === 'busy' || chosen.length === 0} className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50">
            {status === 'busy' ? 'Đang xóa…' : 'Xóa dữ liệu'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
