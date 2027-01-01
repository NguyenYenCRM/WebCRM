import { Search, type LucideIcon } from 'lucide-react';

/** 340 px ở cỡ giao diện 100%. */
export const PANEL_REM = 21.25;
/** 416 px: đủ cho bố cục hẹp của các trang AI. */
export const WIDE_PANEL_REM = 26;
export const PANEL_CLASS =
  'flex h-full shrink-0 flex-col border-r border-slate-200 bg-slate-50 text-slate-800 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
export const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm select-text dark:border-slate-600 dark:bg-slate-900';
export const PRIMARY = 'rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700';
export const SECONDARY = 'rounded-lg px-3 py-1.5 text-sm hover:bg-slate-500/10';

export function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 focus-within:ring-2 focus-within:ring-blue-500 dark:border-slate-600 dark:bg-slate-900">
      <Search className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none select-text placeholder:text-slate-500 dark:placeholder:text-slate-400"
      />
    </label>
  );
}

export function EmptyState({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="px-6 py-12 text-center text-sm text-slate-600 dark:text-slate-300">
      <Icon className="mx-auto mb-3 size-8 text-slate-400 dark:text-slate-500" aria-hidden />
      {text}
    </div>
  );
}

/** Nút nhỏ trong một dòng: hiện khi rê chuột hoặc khi dùng bàn phím. */
export function RowButton({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="grid size-7 shrink-0 place-items-center rounded-md text-slate-600 hover:bg-slate-500/20 dark:text-slate-300"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
