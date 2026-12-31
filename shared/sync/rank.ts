/**
 * Thứ tự của một mục trong thư mục là một chuỗi, so sánh theo mã ký tự. Chen một mục vào giữa chỉ cần
 * đặt chuỗi mới cho riêng mục đó, nên hai máy cùng sắp xếp ít khi giẫm lên nhau.
 */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;
const HEAD = 4;
const MAX_HEAD = BASE ** HEAD;
const STEP = 32;

const value = (char: string | undefined): number => (char === undefined ? 0 : Math.max(0, DIGITS.indexOf(char)));

function encode(n: number): string {
  let text = '';
  for (let i = 0; i < HEAD; i++, n = Math.floor(n / BASE)) text = DIGITS[n % BASE] + text;
  return text;
}
function head(rank: string): number {
  let n = 0;
  for (let i = 0; i < HEAD; i++) n = n * BASE + value(rank[i]);
  return n;
}

/** Chuỗi nằm giữa `low` và `high`; null là không có mục nào ở phía đó. Cần low < high. */
export function between(low: string | null, high: string | null): string {
  if (low === null && high === null) return encode(MAX_HEAD / 2);
  if (high === null && head(low!) + STEP < MAX_HEAD) return encode(head(low!) + STEP);
  if (low === null && head(high!) > STEP) return encode(head(high!) - STEP);
  let prefix = '';
  let bounded = high !== null;
  for (let i = 0; ; i++) {
    const a = value(low?.[i]);
    const b = bounded ? value(high![i]) : BASE;
    if (b - a > 1) return prefix + DIGITS[Math.floor((a + b) / 2)];
    prefix += DIGITS[a];
    if (b > a) bounded = false;
  }
}

function spread(low: string | null, high: string | null, count: number): string[] {
  if (count === 0) return [];
  if (high === null) {
    const ranks: string[] = [];
    for (let i = 0; i < count; i++) ranks.push(low = between(low, null));
    return ranks;
  }
  const left = Math.floor(count / 2);
  const middle = between(low, high);
  return [...spread(low, middle, left), middle, ...spread(middle, high, count - left - 1)];
}

export interface Ranked {
  id: string;
  rank: string | null;
}
export const compareRanked = (a: { id: string; rank: string }, b: { id: string; rank: string }): number =>
  a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * Nhận các mục theo đúng thứ tự đang hiển thị và trả về rank cho từng mục, đổi ít mục nhất có thể.
 * Mục mới ở cuối được đặt sau `floor`.
 */
export function assignRanks(items: readonly Ranked[], floor: string | null = null): Map<string, string> {
  const keep = longestOrdered(items);
  const result = new Map<string, string>();
  let low: string | null = null;
  let waiting: Ranked[] = [];
  const flush = (high: string | null): void => {
    const start = high === null && floor !== null && (low === null || low < floor) ? floor : low;
    spread(start, high, waiting.length).forEach((rank, i) => result.set(waiting[i]!.id, rank));
    waiting = [];
  };
  for (const item of items) {
    // Hai mục trùng rank vẫn đúng thứ tự nhờ id, nhưng không chen gì vào giữa được.
    const usable = item.rank !== null && keep.has(item.id) && (waiting.length === 0 || low === null || low < item.rank);
    if (!usable) {
      waiting.push(item);
      continue;
    }
    flush(item.rank);
    result.set(item.id, low = item.rank!);
  }
  flush(null);
  return result;
}

/** Dãy con dài nhất đã đúng thứ tự: những mục này giữ nguyên rank. */
function longestOrdered(items: readonly Ranked[]): Set<string> {
  const ranked = items.filter((i): i is { id: string; rank: string } => i.rank !== null);
  const tails: number[] = [];
  const previous: number[] = [];
  ranked.forEach((item, i) => {
    let from = 0;
    let to = tails.length;
    while (from < to) {
      const middle = (from + to) >> 1;
      if (compareRanked(ranked[tails[middle]!]!, item) < 0) from = middle + 1;
      else to = middle;
    }
    previous[i] = from > 0 ? tails[from - 1]! : -1;
    tails[from] = i;
  });
  const keep = new Set<string>();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]!) keep.add(ranked[i]!.id);
  return keep;
}
