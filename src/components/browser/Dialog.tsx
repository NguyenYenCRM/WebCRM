import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useOverlay } from '../../hooks/useOverlay';
import { IconButton } from './IconButton';

interface Props {
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}

/** Hộp thoại vẽ đè lên trang web. Esc và nút Đóng đều gọi onClose. */
export function Dialog({ title, onClose, wide, children }: Props) {
  useOverlay(true);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-label={title}
      className={`m-auto max-h-[88vh] ${wide ? 'w-[min(960px,92vw)]' : 'w-[min(560px,92vw)]'} overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-800 shadow-2xl backdrop:bg-slate-900/40 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100`}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <IconButton icon={X} label="Đóng" onClick={() => dialog.current?.close()} />
      </div>
      {children}
    </dialog>
  );
}
