import type { HistoryEntry, HistoryQuery } from '../database';

const PAGE = 1000;
/** Bảng tính coi ô bắt đầu bằng các ký tự này là công thức và có thể chạy nó. */
const FORMULA = /^[=+\-@\t\r]/;
const cell = (value: string): string => `"${(FORMULA.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;
const two = (n: number): string => String(n).padStart(2, '0');
function stamp(time: number): string {
  const d = new Date(time);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

/** Toàn bộ lịch sử, mới nhất trước, mở được bằng Excel, Numbers và Google Trang tính. */
export function historyCsv(list: (query: HistoryQuery) => HistoryEntry[]): string {
  const lines = ['Thời gian,Tiêu đề,Địa chỉ'];
  for (let page = list({ limit: PAGE }); page.length > 0;) {
    for (const { visitedAt, title, url } of page) lines.push([stamp(visitedAt), title, url].map(cell).join(','));
    const last = page.at(-1)!;
    page = page.length < PAGE ? [] : list({ limit: PAGE, after: { visitedAt: last.visitedAt, id: last.id } });
  }
  // Excel chỉ nhận ra UTF-8 khi có dấu này ở đầu file.
  return `\ufeff${lines.join('\r\n')}\r\n`;
}
