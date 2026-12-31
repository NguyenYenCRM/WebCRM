import { useEffect, useState } from 'react';
import type { SiteSetting } from '../../../shared/privacy';
import { useOverlay } from '../../hooks/useOverlay';
import { SECONDARY } from '../sidebar/PanelParts';
import { SettingRow } from './SettingRow';

/** Mở từ biểu tượng ổ khóa: kết nối, quyền và dữ liệu của website đang xem. */
export function SiteInfo({ url, onClose }: { url: string; onClose: () => void }) {
  useOverlay(true);
  const [settings, setSettings] = useState<SiteSetting[]>([]);
  const [changed, setChanged] = useState(false);
  const { permissions, privacy, command } = window.webcrm;
  useEffect(() => void window.webcrm.permissions.currentSite().then((list) => setSettings(list ?? [])), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const secure = url.startsWith('https://');

  return (
    <>
      <div className="fixed inset-0 z-20" onMouseDown={onClose} />
      <div role="dialog" aria-label="Thông tin trang web" className="absolute top-11 left-0 z-30 w-80 rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
        <h2 className="truncate text-sm font-semibold">{new URL(url).host}</h2>
        <p className={`mt-1 text-xs ${secure ? 'text-slate-600 dark:text-slate-300' : 'text-amber-700 dark:text-amber-400'}`}>
          {secure
            ? 'Kết nối được mã hóa. Điều này không có nghĩa là nội dung trang đáng tin.'
            : 'Kết nối không được mã hóa. Đừng nhập mật khẩu hay thông tin riêng ở đây.'}
        </p>
        <ul className="mt-3 border-t border-slate-200 pt-2 dark:border-white/10">
          {settings.map((s) => (
            <SettingRow
              key={s.permission}
              setting={s}
              onChange={(decision) => {
                setSettings(settings.map((x) => (x === s ? { ...s, decision } : x)));
                setChanged(true);
                void permissions.set(s.origin, s.permission, decision);
              }}
            />
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-white/10">
          <button type="button" className={`${SECONDARY} text-red-700 dark:text-red-400`} onClick={() => void privacy.clearCurrentSite().then((done) => done && onClose())}>
            Xóa cookie và dữ liệu
          </button>
          {changed && <button type="button" className={SECONDARY} onClick={() => { void command('reload'); onClose(); }}>Tải lại để áp dụng</button>}
        </div>
      </div>
    </>
  );
}
