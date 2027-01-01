import type { GroupColor } from '../../../shared/tools';

/** Tên màu, nền của nhãn nhóm và vạch dưới các tab trong nhóm. */
export const GROUP_STYLES: Record<GroupColor, { label: string; solid: string; line: string }> = {
  blue: { label: 'Xanh dương', solid: 'bg-sky-700 text-white', line: 'border-sky-600 dark:border-sky-400' },
  red: { label: 'Đỏ', solid: 'bg-red-700 text-white', line: 'border-red-600 dark:border-red-400' },
  amber: { label: 'Vàng cam', solid: 'bg-orange-700 text-white', line: 'border-orange-500 dark:border-orange-400' },
  green: { label: 'Xanh lá', solid: 'bg-emerald-700 text-white', line: 'border-emerald-600 dark:border-emerald-400' },
  pink: { label: 'Hồng', solid: 'bg-pink-700 text-white', line: 'border-pink-500 dark:border-pink-400' },
  violet: { label: 'Tím', solid: 'bg-purple-700 text-white', line: 'border-purple-600 dark:border-purple-400' },
  cyan: { label: 'Xanh ngọc', solid: 'bg-cyan-700 text-white', line: 'border-cyan-600 dark:border-cyan-400' },
  slate: { label: 'Xám', solid: 'bg-slate-600 text-white', line: 'border-slate-500 dark:border-slate-400' }
};
export const UNNAMED_GROUP = 'Nhóm chưa đặt tên';
