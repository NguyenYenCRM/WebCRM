import { Shield, ShieldOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { belongsTo, parseSites, siteOf } from '../../../shared/safety';
import { useOverlay } from '../../hooks/useOverlay';
import { showSettingsSection } from '../../pages/settings-section';
import { useActiveTab } from '../../stores/browser-store';
import { usePreference } from '../../stores/preferences';
import { IconButton } from '../browser/IconButton';
import { Switch } from '../settings/Controls';
import { SECONDARY } from '../sidebar/PanelParts';

/** Hình khiên cạnh thanh địa chỉ: số quảng cáo đã chặn và công tắc cho riêng website đang xem. */
export function AdBlockButton() {
  const tab = useActiveTab();
  const enabled = usePreference('ads.block');
  const allowed = usePreference('ads.allowed');
  const [open, setOpen] = useState(false);
  const close = useCallback((): void => {
    setOpen(false);
    void window.webcrm.command('focus-page');
  }, []);
  useEffect(() => setOpen(false), [tab?.id, tab?.url]);
  const site = tab && !tab.error ? siteOf(tab.url) : '';
  if (!enabled || !site) return null;
  const on = !parseSites(allowed).some((s) => belongsTo(site, s));
  return (
    <div className="no-drag relative shrink-0">
      <IconButton icon={on ? Shield : ShieldOff} label={on ? 'Đang chặn quảng cáo' : 'Không chặn quảng cáo trên trang này'} onClick={() => setOpen(true)} />
      {open && <Popover site={site} on={on} onClose={close} />}
    </div>
  );
}

function Popover({ site, on, onClose }: { site: string; on: boolean; onClose: () => void }) {
  useOverlay(true);
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => void window.webcrm.adblock.count().then(setCount, () => undefined), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-20" onMouseDown={onClose} />
      <div role="dialog" aria-label="Chặn quảng cáo" className="absolute top-10 right-0 z-30 w-80 rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="ads-site" className="min-w-0 text-sm font-semibold">
            Chặn quảng cáo
            <span className="block truncate text-xs font-normal text-slate-600 dark:text-slate-300">{site}</span>
          </label>
          <Switch id="ads-site" checked={on} onChange={(value) => { onClose(); void window.webcrm.adblock.setSite(value); }} />
        </div>
        <p role="status" className="mt-3 text-sm">
          {!on ? 'Đang tắt cho trang này.' : count ? `Đã chặn ${count.toLocaleString('vi-VN')} yêu cầu quảng cáo trên trang này.` : count === 0 ? 'Chưa gặp quảng cáo nào trên trang này.' : 'Đang bật cho trang này.'}
        </p>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Trang hiện sai? Tắt tại đây, trang sẽ tự tải lại.</p>
        <button type="button" className={`${SECONDARY} mt-3`} onClick={() => { onClose(); showSettingsSection('ads'); }}>Cài đặt chặn quảng cáo</button>
      </div>
    </>
  );
}
