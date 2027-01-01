import { KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOverlay } from '../../hooks/useOverlay';
import { useActiveTab, useBrowserStore } from '../../stores/browser-store';
import { IconButton } from '../browser/IconButton';
import { AccountList } from './AccountPicker';

/** Chìa khóa trên thanh công cụ, chỉ hiện khi trang có ô đăng nhập và đã có tài khoản được lưu. */
export function PasswordButton() {
  const tab = useActiveTab();
  const some = useBrowserStore((s) => s.passwords.accounts.length > 0);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [tab?.id, tab?.url]);
  if (!some) return null;
  return (
    <div className="no-drag relative shrink-0">
      <IconButton icon={KeyRound} label="Điền mật khẩu đã lưu" onClick={() => setOpen(!open)} />
      {open && <Popover onClose={() => setOpen(false)} />}
    </div>
  );
}

function Popover({ onClose }: { onClose: () => void }) {
  useOverlay(true);
  const accounts = useBrowserStore((s) => s.passwords.accounts);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-20" onMouseDown={onClose} />
      <div role="dialog" aria-label="Mật khẩu đã lưu cho trang này" className="absolute top-10 right-0 z-30 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white pt-1 text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
        <AccountList accounts={accounts} onPicked={onClose} />
      </div>
    </>
  );
}
