import { TriangleAlert } from 'lucide-react';
import { useBrowserStore } from '../../stores/browser-store';
import { closeInstall, confirmInstall, useInstall } from '../../stores/extension-install';
import { Dialog } from '../browser/Dialog';
import { BUTTON } from '../settings/Controls';
import { ExtensionIcon } from './ExtensionIcon';

const PRIMARY = 'shrink-0 rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60';

/** Người dùng luôn xem quyền ở đây trước khi tiện ích được chạy dòng mã nào. */
export function InstallDialog() {
  const install = useInstall((s) => s.install);
  const profile = useBrowserStore((s) => s.profile.name);
  if (install.step === 'none') return null;
  if (install.step === 'loading') return <Dialog title="Đang mở tiện ích…" onClose={closeInstall}><p role="status" className="py-6 text-sm">Đang tải và kiểm tra. Chưa có gì được cài.</p></Dialog>;
  if (install.step === 'message') {
    return (
      <Dialog title={install.title} onClose={closeInstall}>
        <p role="alert" className="py-5 text-sm">{install.text}</p>
        <div className="flex justify-end"><button type="button" className={PRIMARY} onClick={closeInstall}>Đóng</button></div>
      </Dialog>
    );
  }
  const { pending, busy } = install;
  return (
    <Dialog title={pending.replaces ? 'Thay bản đang cài?' : 'Thêm tiện ích?'} onClose={closeInstall}>
      <div className="mt-4 flex items-start gap-3">
        <ExtensionIcon icon={pending.icon} className="size-12" />
        <div className="min-w-0">
          <p className="font-semibold break-words">{pending.name}</p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Phiên bản {pending.version}{pending.replaces && `, thay cho bản ${pending.replaces}`}. Chỉ thêm vào hồ sơ "{profile}".
          </p>
          {pending.description && <p className="mt-1 text-sm break-words">{pending.description}</p>}
        </div>
      </div>
      <h3 className="mt-5 text-sm font-semibold">Tiện ích này sẽ có thể</h3>
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm">
        {pending.permissions.map((p) => <li key={p}>{p}</li>)}
        {pending.permissions.length === 0 && <li>Không đòi quyền đặc biệt nào</li>}
      </ul>
      {pending.limits.length > 0 && (
        <div className="mt-4 flex gap-2.5 rounded-xl bg-amber-500/15 p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
          <div><p className="font-medium">Có phần không chạy được trong WebCRM</p>{pending.limits.map((l) => <p key={l}>{l}</p>)}</div>
        </div>
      )}
      <p className="mt-4 text-xs text-slate-600 dark:text-slate-400">Chỉ thêm tiện ích mà bạn tin người làm ra nó. Tiện ích không chạy trong cửa sổ riêng tư.</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={BUTTON} onClick={closeInstall}>Hủy</button>
        <button type="button" className={PRIMARY} disabled={busy} onClick={() => void confirmInstall()}>{busy ? 'Đang thêm…' : pending.replaces ? 'Thay thế' : 'Thêm tiện ích'}</button>
      </div>
    </Dialog>
  );
}
