import { EyeOff } from 'lucide-react';
import { useBrowserStore } from '../../stores/browser-store';
import { Avatar } from './Avatar';

export function ProfileButton() {
  const { name, avatar } = useBrowserStore((s) => s.profile);
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  const label = isPrivate ? `Cửa sổ riêng tư của hồ sơ ${name}` : `Hồ sơ: ${name}`;
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => void window.webcrm.profiles.showMenu()}
      className={`no-drag flex h-8 shrink-0 items-center gap-1.5 rounded-full px-1 hover:bg-blue-600/10 dark:hover:bg-white/10 ${isPrivate ? 'bg-violet-500/25 pr-3 text-violet-100' : ''}`}
    >
      {isPrivate
        ? <><EyeOff className="ml-1.5 size-4" aria-hidden /><span className="text-xs font-semibold">Riêng tư</span></>
        : <Avatar avatar={avatar} />}
    </button>
  );
}
