import { EyeOff } from 'lucide-react';
import type { SyncState } from '../../../shared/sync/api';
import { useLibrary } from '../../hooks/useLibrary';
import { useBrowserStore } from '../../stores/browser-store';
import { Avatar } from './Avatar';

const load = (): Promise<SyncState> => window.webcrm.sync.state();

export function ProfileButton() {
  const sync = useLibrary('sync', load);
  const { name, avatar } = useBrowserStore((s) => s.profile);
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  const email = isPrivate ? null : sync?.email ?? null;
  const photo = email ? sync?.photo : null;
  const label = isPrivate ? `Cửa sổ riêng tư của hồ sơ ${name}` : email ? `Hồ sơ: ${name}. Đã đăng nhập ${email}` : `Hồ sơ: ${name}`;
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
        : (
          <span className="relative">
            {/* Hình do người dùng chọn cho hồ sơ thì giữ nguyên. */}
            {photo && (photo.chosen || avatar === 'user')
              ? <img src={photo.image} alt="" className="size-7 rounded-full object-cover" draggable={false} />
              : email && avatar === 'user'
              ? <span className="grid size-6 place-items-center rounded-full bg-blue-700 text-xs font-semibold text-white uppercase" aria-hidden>{[...email][0]}</span>
              : <Avatar avatar={avatar} />}
            {email && <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-white bg-green-600 dark:border-slate-900" aria-hidden />}
          </span>
        )}
    </button>
  );
}
