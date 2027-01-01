/** Các hàm mà phần dùng chung với bản máy tính cần, nhưng WebView Android cũ (Chrome 87) và iOS 15 chưa có. */
const define = (target: object, name: string, value: unknown): void => {
  if (!(name in target)) Object.defineProperty(target, name, { value, configurable: true, writable: true });
};

define(AbortSignal, 'timeout', (ms: number) => {
  const controller = new AbortController();
  // WebKit cũ bỏ qua lý do hủy, nên gắn thẳng vào tín hiệu.
  const reason = new DOMException('Quá thời gian chờ', 'TimeoutError');
  setTimeout(() => {
    controller.abort(reason);
    if (controller.signal.reason !== reason) Object.defineProperty(controller.signal, 'reason', { value: reason });
  }, ms);
  return controller.signal;
});
define(Map, 'groupBy', <T, K>(items: Iterable<T>, keyOf: (item: T) => K) => {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
});
function at<T>(this: ArrayLike<T>, index: number): T | undefined {
  const i = Math.trunc(index) || 0;
  return this[i < 0 ? this.length + i : i];
}
define(Array.prototype, 'at', at);
define(String.prototype, 'at', at);
define(Array.prototype, 'findLastIndex', function findLastIndex<T>(this: T[], test: (item: T, i: number, all: T[]) => boolean) {
  for (let i = this.length - 1; i >= 0; i--) if (test(this[i]!, i, this)) return i;
  return -1;
});
define(Array.prototype, 'findLast', function findLast<T>(this: T[], test: (item: T, i: number, all: T[]) => boolean) {
  return this[this.findLastIndex(test)];
});
define(Object, 'hasOwn', (object: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(object, key));
define(String.prototype, 'toWellFormed', function toWellFormed(this: string) {
  return this.replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (c) => (c.length === 2 ? c : '\ufffd'));
});
define(URL, 'canParse', (url: string, base?: string) => {
  try {
    return Boolean(new URL(url, base));
  } catch {
    return false;
  }
});
export {};
