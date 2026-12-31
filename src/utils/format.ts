import type { HistoryRange } from '../../shared/library';

export const HISTORY_RANGE_LABELS: readonly [HistoryRange, string][] = [
  ['hour', 'Một giờ qua'], ['day', '24 giờ qua'], ['week', '7 ngày qua'], ['month', '4 tuần qua'], ['all', 'Từ trước đến nay']
];

const NUMBER = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const DAY = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const TIME = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });

export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? value : NUMBER.format(value)} ${UNITS[unit]}`;
}

export function formatTimeLeft(seconds: number): string {
  if (seconds < 60) return `còn ${Math.max(1, Math.ceil(seconds))} giây`;
  if (seconds < 3600) return `còn ${Math.ceil(seconds / 60)} phút`;
  return `còn ${NUMBER.format(seconds / 3600)} giờ`;
}

export const formatTime = (time: number): string => TIME.format(time);

export function formatDay(time: number, now = Date.now()): string {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const text = DAY.format(time);
  if (time >= midnight.getTime()) return `Hôm nay, ${text}`;
  midnight.setDate(midnight.getDate() - 1);
  return time >= midnight.getTime() ? `Hôm qua, ${text}` : text;
}
