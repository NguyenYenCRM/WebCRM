/** Ẩn phần tử quảng cáo. Trang gửi các tên class và id nó có, giao diện trả về kiểu ẩn cho đúng những tên nằm trong bộ lọc. */

export interface Hider { add(css: string, more: boolean): void }

const SCAN_MS = 250;
const MAX_TOKENS = 4000;

export function createHider(ask: (tokens: string[]) => void): Hider {
  let sheet: CSSStyleSheet | null = null;
  const seen = new Set<string>();
  let fresh: string[] = [];
  let watching = false;
  let timer = 0;

  /** Cách này không bị chính sách nội dung (CSP) của trang chặn như một thẻ style có chữ. */
  function open(): CSSStyleSheet | null {
    try {
      const made = new CSSStyleSheet();
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, made];
      return made;
    } catch {
      const style = document.createElement('style');
      (document.head ?? document.documentElement)?.append(style);
      return style.sheet;
    }
  }
  const collect = (el: Element): void => {
    const add = (token: string): void => {
      if (seen.has(token) || seen.size > 50_000) return;
      seen.add(token);
      fresh.push(token);
    };
    if (el.id) add(`#${el.id}`);
    for (const name of el.classList) add(`.${name}`);
  };
  const flush = (): void => {
    timer = 0;
    while (fresh.length) ask(fresh.splice(0, MAX_TOKENS));
  };
  const schedule = (): void => { timer ||= window.setTimeout(flush, SCAN_MS); };
  const look = (root: Element): void => {
    collect(root);
    for (const el of root.querySelectorAll('[class], [id]')) collect(el);
  };
  function watch(): void {
    watching = true;
    new MutationObserver((changes) => {
      for (const { type, target, addedNodes } of changes) {
        if (type === 'attributes') collect(target as Element);
        else for (const node of addedNodes) if (node instanceof Element) look(node);
      }
      if (fresh.length) schedule();
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'id'] });
    if (document.documentElement) look(document.documentElement);
    flush();
  }
  return {
    add(css, more) {
      if (css) {
        sheet ??= open();
        for (const rule of css.split('\n')) {
          try {
            sheet?.insertRule(rule, sheet.cssRules.length);
          } catch {
            // Trình duyệt cũ không hiểu bộ chọn này; các bộ chọn khác vẫn có hiệu lực.
          }
        }
      }
      if (more && !watching) watch();
    }
  };
}
