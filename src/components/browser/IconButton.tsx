import type { LucideIcon } from 'lucide-react';

interface Props {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

export function IconButton({ icon: Icon, label, onClick, disabled = false }: Props) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="no-drag grid size-8 shrink-0 place-items-center rounded-lg text-slate-700 transition-colors hover:bg-blue-600/10 active:bg-blue-600/20 disabled:text-slate-400 disabled:hover:bg-transparent dark:text-slate-200 dark:hover:bg-white/10 dark:disabled:text-slate-600"
    >
      <Icon className="size-[1.125rem]" aria-hidden />
    </button>
  );
}
