import { KeyRound, WandSparkles } from 'lucide-react';
import { useEffect } from 'react';
import type { AccountChoice, PasswordState } from '../../../shared/passwords';
import { useOverlay } from '../../hooks/useOverlay';
import { useBrowserStore } from '../../stores/browser-store';
import { showSettingsSection } from '../../pages/settings-section';

const ITEM = 'flex min-h-11 w-full items-center gap-3 px-3 py-1.5 text-left text-sm hover:bg-blue-600/10 focus-visible:bg-blue-600/10 dark:hover:bg-white/10 dark:focus-visible:bg-white/10';

/** Danh sách tài khoản ngay dưới ô đăng nhập. Do giao diện vẽ, nên website không đọc hay che được. */
export function AccountPicker() {
  const picker = useBrowserStore((s) => s.passwords.picker);
  return picker && <Dropdown {...picker} />;
}

function Dropdown({ x, y, width, kind }: NonNullable<PasswordState['picker']>) {
  useOverlay(true);
  const accounts = useBrowserStore((s) => s.passwords.accounts);
  const { passwords } = window.webcrm;
  const close = (): void => void passwords.closePicker();
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, []);
  const size = Math.min(Math.max(width, 260), 420);
  return (
    <div className="fixed inset-0 z-40" onMouseDown={close} onWheel={close}>
      <div
        role="dialog" aria-label={kind === 'accounts' ? 'Chọn tài khoản để điền' : 'Gợi ý mật khẩu'} onMouseDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}
        style={{ width: size, left: Math.max(8, Math.min(x, innerWidth - size - 8)), top: Math.min(y + 4, innerHeight - 120) }}
        className="absolute overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-800 dark:text-slate-100"
      >
        {kind === 'accounts' ? <AccountList accounts={accounts} /> : (
          <button type="button" className={ITEM} onClick={() => void passwords.fillGenerated()}>
            <WandSparkles className="size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
            <span><span className="block font-medium">Dùng mật khẩu mạnh</span><span className="block text-xs text-slate-600 dark:text-slate-400">WebCRM tạo giúp và hỏi lưu sau khi bạn gửi</span></span>
          </button>
        )}
      </div>
    </div>
  );
}

export function AccountList({ accounts, onPicked }: { accounts: AccountChoice[]; onPicked?: () => void }) {
  return (
    <>
      <ul className="max-h-60 overflow-y-auto">
        {accounts.map(({ id, username, host }) => (
          <li key={id}>
            <button type="button" className={ITEM} onClick={() => { void window.webcrm.passwords.fill(id); onPicked?.(); }}>
              <KeyRound className="size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate font-medium">{username || 'Không có tên đăng nhập'}</span>
                <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{host}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button" className="w-full border-t border-slate-200 px-3 py-2 text-left text-xs text-slate-600 hover:bg-slate-500/10 dark:border-white/10 dark:text-slate-300"
        onClick={() => { void window.webcrm.passwords.closePicker(); onPicked?.(); showSettingsSection('passwords'); }}
      >
        Quản lý mật khẩu
      </button>
    </>
  );
}
