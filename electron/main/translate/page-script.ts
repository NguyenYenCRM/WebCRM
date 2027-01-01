/**
 * Mã chạy trong trang, ở một "thế giới" tách riêng: trang không thấy và không sửa được nó.
 * Hàm này được chuyển thành chữ rồi đưa vào trang, nên không được dùng bất cứ thứ gì khai báo bên ngoài nó.
 *
 * Chữ được gom theo câu, kể cả khi câu bị chia bởi liên kết hay chữ đậm: mỗi thẻ con thành <b id>, mỗi hình hoặc
 * đoạn mã thành <img id>. Khi có bản dịch thì chỉ thay chữ và xếp lại đúng các thẻ cũ, không tạo lại thẻ,
 * nên nút bấm và liên kết của trang vẫn hoạt động.
 */
export interface PageItem {
  id: number;
  html: string;
}
export interface PageTranslator {
  /** Chữ mẫu để nhận ra ngôn ngữ. */
  probe(): { lang: string; text: string; refuses: boolean };
  start(source: string, target: string): void;
  /** Lượt chữ kế tiếp, phần đang nhìn thấy trước. `wait`: đợi tới khi có chữ mới. Trả về null khi đã thôi dịch. */
  next(wait: boolean): Promise<PageItem[] | null>;
  put(items: { id: number; html: string | null }[]): void;
  restore(): void;
}

export function installPageTranslator(): void {
  const scope = globalThis as unknown as { webcrmTranslator?: PageTranslator };
  if (scope.webcrmTranslator) return;

  interface Unit { id: number; parent: Node; nodes: Node[]; slots: Element[]; html: string; attribute: string | null }
  interface Piece { text: string; slot: number; kids: Piece[]; solid: boolean }

  const BATCH_LETTERS = 1200;
  const MAX_UNIT = 8000;
  const MAX_REPEATS = 25;
  const MAX_CACHE = 5000;
  /** Không dịch gì bên trong. */
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'CODE', 'PRE', 'KBD', 'SAMP', 'VAR', 'TEXTAREA', 'INPUT', 'IFRAME', 'OBJECT', 'EMBED', 'CANVAS', 'VIDEO', 'AUDIO', 'MATH', 'SVG', 'IMG', 'PICTURE']);
  /** Nằm giữa câu như một khối nguyên, nhưng chữ bên trong được dịch riêng. */
  const SEPARATE = new Set(['BUTTON', 'SELECT', 'METER', 'PROGRESS', 'DETAILS']);
  const INLINE = new Set(['A', 'ABBR', 'ACRONYM', 'B', 'BDI', 'BDO', 'BIG', 'CITE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS', 'LABEL', 'MARK', 'NOBR', 'Q', 'RUBY', 'S', 'SMALL', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP', 'TIME', 'TT', 'U', 'WBR', 'BR']);
  const SENTENCE_BOX = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'FIGCAPTION', 'CAPTION', 'DT', 'DD']);
  const WORD = /\p{L}{2}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
  /** Ngôn ngữ không viết bằng chữ cái La-tinh. */
  const OTHER_LETTERS = new Set(['ar', 'be', 'bg', 'bn', 'el', 'fa', 'gu', 'hbs', 'he', 'hi', 'ja', 'kn', 'ko', 'ml', 'mr', 'ru', 'ta', 'te', 'th', 'ug', 'uk', 'ur', 'zh', 'zh_hant']);
  const VIETNAMESE = /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi;
  const ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'value'];

  let target = '';
  /** Ngôn ngữ của cả trang; phần ghi rõ là tiếng khác thì để nguyên. */
  let own = '';
  let latin = false;
  let active = false;
  let lastId = 0;
  let wake: (() => void) | null = null;
  const pending = new Map<number, Unit>();
  const sent = new Map<number, Unit>();
  const cache = new Map<string, string>();
  /** Chữ gốc và chữ đã dịch của từng nút chữ. */
  const done = new WeakMap<Node, { original: string; translated: string; times: number }>();
  const attributesDone = new WeakMap<Element, Map<string, { original: string; translated: string }>>();
  /** Nút do phần dịch thêm vào. */
  const added = new WeakSet<Node>();
  /** Thứ tự ban đầu của các thẻ con ở những chỗ phải xếp lại câu. */
  const order = new WeakMap<Node, Node[]>();
  const waitingUnit = new WeakMap<Node, number>();
  const shadows = new Set<ShadowRoot>();
  const dirty = new Set<Element | ShadowRoot>();
  let dirtyTimer = 0;

  const isText = (node: Node): node is Text => node.nodeType === 3;
  const isElement = (node: Node): node is Element => node.nodeType === 1;
  const tagOf = (el: Element): string => el.tagName.toUpperCase();
  const base = (tag: string): string => tag.toLowerCase().split(/[-_]/)[0]!;
  const foreign = (el: Element): boolean => {
    const lang = el.getAttribute('lang');
    return own !== '' && !!lang && el !== document.documentElement && el !== document.body && base(lang) !== own;
  };
  const refuses = (el: Element): boolean =>
    SKIP.has(tagOf(el)) || foreign(el) || el.getAttribute('translate') === 'no' || el.classList.contains('notranslate') || (el as HTMLElement).isContentEditable === true;
  const sourceOf = (node: Text): string => {
    if (added.has(node)) return '';
    const known = done.get(node);
    return known && known.translated === node.data ? known.original : node.data;
  };
  const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const unescape = (text: string): string => text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (dec || hex) return String.fromCodePoint(Math.min(0x10ffff, dec ? Number(dec) : parseInt(hex!, 16)));
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' } as Record<string, string>)[name!] ?? all;
  });
  const worthIt = (text: string): boolean => {
    if (!WORD.test(text) || text.length > MAX_UNIT || /^\s*(https?:\/\/\S+|\S+@\S+\.\S+)\s*$/.test(text)) return false;
    // Tên ngôn ngữ, trích dẫn bằng chữ viết khác hẳn: bộ dịch này không biết.
    if (latin && !/\p{Script=Latin}{2}/u.test(text)) return false;
    // Đoạn vốn đã là tiếng Việt thì để nguyên.
    return target !== 'vi' || (text.match(VIETNAMESE)?.length ?? 0) < Math.max(2, text.length * 0.04);
  };

  // ---- Gom chữ ------------------------------------------------------------

  const styleInline = (el: Element): boolean => {
    const { display, float, position } = getComputedStyle(el);
    return (display.startsWith('inline') || display === 'contents' || display.startsWith('ruby')) && float === 'none' && position !== 'absolute' && position !== 'fixed';
  };
  const inSentence = (el: Element): boolean => {
    if (tagOf(el) === 'BR') return true;
    if (refuses(el) || SEPARATE.has(tagOf(el))) return styleInline(el);
    return INLINE.has(tagOf(el)) && !el.shadowRoot && styleInline(el) && Array.from(el.children).every(inSentence);
  };
  const solid = (el: Element): boolean => tagOf(el) === 'BR' || tagOf(el) === 'WBR' || refuses(el) || SEPARATE.has(tagOf(el));

  function serialize(node: Node, slots: Element[], keepSpaces: boolean): string {
    if (isText(node)) return escape(keepSpaces ? sourceOf(node) : sourceOf(node).replace(/\s+/g, ' '));
    if (!isElement(node) || added.has(node)) return '';
    const slot = slots.push(node) - 1;
    if (solid(node)) return `<img id="${slot}">`;
    return `<b id="${slot}">${Array.from(node.childNodes, (kid) => serialize(kid, slots, keepSpaces)).join('')}</b>`;
  }

  function textIn(node: Node): string {
    if (isText(node)) return sourceOf(node);
    return isElement(node) && !solid(node) ? Array.from(node.childNodes, textIn).join('') : '';
  }

  const settled = (node: Node): boolean => {
    if (isText(node)) return added.has(node) || done.get(node)?.translated === node.data || !node.data.trim();
    return !isElement(node) || solid(node) || Array.from(node.childNodes).every(settled);
  };

  /** Đưa các thẻ con về thứ tự ban đầu trước khi dịch lại một đoạn vừa bị trang sửa. */
  function unorder(node: Node): void {
    const kids = order.get(node);
    if (kids) {
      order.delete(node);
      const known = new Set(kids);
      const extra = Array.from(node.childNodes).filter((n) => !known.has(n) && !added.has(n));
      for (const kid of kids) if (kid.parentNode === node) node.appendChild(kid);
      for (const kid of extra) node.appendChild(kid);
    }
    for (const kid of Array.from(node.childNodes)) {
      if (added.has(kid)) node.removeChild(kid);
      else if (isElement(kid) && kid.childNodes.length) unorder(kid);
    }
  }

  function queue(parent: Node, run: Node[]): void {
    while (run.length && isText(run[0]!) && !run[0].data.trim() && !done.has(run[0])) run.shift();
    while (run.length && isText(run.at(-1)!) && !(run.at(-1) as Text).data.trim() && !done.has(run.at(-1)!)) run.pop();
    const nodes = run.filter((n) => !added.has(n));
    if (!nodes.length || nodes.every(settled) || !worthIt(nodes.map(textIn).join(''))) return;
    const slots: Element[] = [];
    const box = isElement(parent) ? parent : (parent as ShadowRoot).host;
    const keepSpaces = /^(pre|break-spaces)/.test(getComputedStyle(box).whiteSpace);
    add({ id: 0, parent, nodes, slots, html: nodes.map((n) => serialize(n, slots, keepSpaces)).join(''), attribute: null });
  }

  function add(unit: Unit): void {
    const first = unit.nodes[0]!;
    if (!unit.attribute) {
      if ((done.get(first)?.times ?? 0) > MAX_REPEATS) return;
      const before = waitingUnit.get(first);
      const same = before === undefined ? undefined : pending.get(before) ?? sent.get(before);
      if (same?.html === unit.html) return;
      if (before !== undefined) pending.delete(before);
    }
    const known = cache.get(unit.html);
    if (known !== undefined) return apply(unit, known);
    unit.id = ++lastId;
    pending.set(unit.id, unit);
    if (!unit.attribute) waitingUnit.set(first, unit.id);
  }

  function readAttributes(el: Element): void {
    for (const name of ATTRIBUTES) {
      const value = el.getAttribute(name);
      if (!value || (name === 'value' && !(tagOf(el) === 'INPUT' && /^(submit|button|reset)$/i.test(el.getAttribute('type') ?? '')))) continue;
      if (attributesDone.get(el)?.get(name)?.translated === value || !worthIt(value)) continue;
      add({ id: 0, parent: el, nodes: [el], slots: [], html: escape(value), attribute: name });
    }
  }

  function collect(root: Element | ShadowRoot): void {
    if (isElement(root)) {
      const input = tagOf(root) === 'INPUT' || tagOf(root) === 'TEXTAREA';
      if (root.getAttribute('translate') !== 'no' && !root.classList.contains('notranslate') && (input || !refuses(root))) readAttributes(root);
      if (refuses(root)) return;
      if (root.shadowRoot) {
        observe(root.shadowRoot);
        collect(root.shadowRoot);
      }
    }
    const kids = Array.from(root.childNodes);
    const hasText = kids.some((k) => isText(k) && WORD.test(sourceOf(k)));
    const grouped = hasText || (isElement(root) && SENTENCE_BOX.has(tagOf(root)) && kids.filter(isElement).some((k) => tagOf(k) !== 'A' && tagOf(k) !== 'IMG'));
    let run: Node[] = [];
    const flush = (): void => {
      if (run.length) queue(root, run);
      run = [];
    };
    for (const kid of kids) {
      if (isText(kid)) run.push(kid);
      else if (isElement(kid)) {
        if (tagOf(kid) === 'BR') flush();
        else if (grouped && inSentence(kid)) {
          run.push(kid);
          inside(kid);
        } else {
          flush();
          collect(kid);
        }
      }
    }
    flush();
  }

  /** Nút bấm và chú thích nằm trong một câu: dịch riêng. */
  function inside(el: Element): void {
    if (SEPARATE.has(tagOf(el))) return collect(el);
    if (refuses(el)) return tagOf(el) === 'INPUT' ? readAttributes(el) : undefined;
    readAttributes(el);
    for (const kid of Array.from(el.children)) inside(kid);
  }

  // ---- Đặt bản dịch vào trang -----------------------------------------------

  function parse(html: string): Piece[] {
    const top: Piece = { text: '', slot: -1, kids: [], solid: false };
    const stack = [top];
    for (const [, close, tag, id, text] of html.matchAll(/<(\/?)(b|img)(?: id="?(\d+)"?)?\s*\/?>|([^<]+|<)/g)) {
      const here = stack.at(-1)!;
      if (text !== undefined) here.kids.push({ text: unescape(text), slot: -1, kids: [], solid: true });
      else if (close) {
        if (stack.length > 1 && tag === 'b') stack.pop();
      } else {
        const piece: Piece = { text: '', slot: Number(id ?? -1), kids: [], solid: tag === 'img' };
        here.kids.push(piece);
        if (tag === 'b') stack.push(piece);
      }
    }
    return top.kids;
  }

  const hasWords = (piece: Piece): boolean => piece.text.trim() !== '' || piece.kids.some(hasWords);

  /** Bộ dịch đôi khi tách một thẻ làm hai và để một nửa trống: bỏ nửa trống. */
  function dropEmpty(pieces: Piece[]): void {
    const full = new Set<number>();
    const note = (list: Piece[]): void => {
      for (const p of list) {
        if (p.slot >= 0 && hasWords(p)) full.add(p.slot);
        note(p.kids);
      }
    };
    note(pieces);
    const drop = (list: Piece[]): Piece[] => list.filter((p) => p.slot < 0 || p.solid || hasWords(p) || !full.has(p.slot)).map((p) => ({ ...p, kids: drop(p.kids) }));
    pieces.splice(0, pieces.length, ...drop(pieces));
  }

  function setText(node: Text, text: string): void {
    const known = done.get(node);
    done.set(node, { original: known && known.translated === node.data ? known.original : node.data, translated: text, times: (known?.times ?? 0) + 1 });
    if (node.data !== text) node.data = text;
  }

  function blank(node: Node): void {
    if (isText(node)) {
      if (!added.has(node) && node.data) setText(node, '');
    } else if (isElement(node) && !solid(node)) node.childNodes.forEach(blank);
  }

  function fill(parent: Node, region: Node[], pieces: Piece[], slots: Element[], used: Set<number>): void {
    const texts = region.filter((n): n is Text => isText(n) && !added.has(n));
    const wanted: Node[] = [];
    for (const piece of pieces) {
      const element = slots[piece.slot];
      if (element) {
        const again = used.has(piece.slot);
        if (piece.solid && again) continue;
        used.add(piece.slot);
        const node = again ? (element.cloneNode(false) as Element) : element;
        if (again) {
          node.removeAttribute('id');
          added.add(node);
        }
        wanted.push(node);
        if (!piece.solid) fill(node, again ? [] : Array.from(node.childNodes), piece.kids, slots, used);
      } else if (piece.text) {
        const reuse = texts.shift();
        if (reuse) setText(reuse, piece.text);
        else {
          const extra = document.createTextNode(piece.text);
          added.add(extra);
          wanted.push(extra);
          continue;
        }
        wanted.push(reuse);
      }
    }
    for (const rest of region) {
      if (wanted.includes(rest)) continue;
      if (added.has(rest)) parent.removeChild(rest);
      else {
        // Thẻ mà bộ dịch bỏ mất vẫn nằm trong trang, chỉ hết chữ.
        if (!isElement(rest) || !used.has(slots.indexOf(rest))) blank(rest);
        if (rest.parentNode === parent) wanted.push(rest);
      }
    }
    const current = region.filter((n) => n.parentNode === parent);
    if (current.length === wanted.length && wanted.every((n, i) => n === current[i])) return;
    if (!order.has(parent)) order.set(parent, Array.from(parent.childNodes).filter((n) => !added.has(n)));
    const last = region.at(-1);
    let anchor: Node | null = last && last.parentNode === parent ? last.nextSibling : null;
    for (let i = wanted.length - 1; i >= 0; i--) {
      if (wanted[i]!.nextSibling !== anchor || wanted[i]!.parentNode !== parent) parent.insertBefore(wanted[i]!, anchor);
      anchor = wanted[i]!;
    }
  }

  function apply(unit: Unit, html: string): void {
    if (unit.attribute) {
      const el = unit.nodes[0] as Element;
      const name = unit.attribute;
      const value = el.getAttribute(name);
      if (value === null || escape(value) !== unit.html) return;
      const all = attributesDone.get(el) ?? new Map<string, { original: string; translated: string }>();
      const translated = unescape(html.replace(/<[^>]*>/g, ''));
      all.set(name, { original: value, translated });
      attributesDone.set(el, all);
      el.setAttribute(name, translated);
      return;
    }
    const pieces = parse(html);
    dropEmpty(pieces);
    // Thẻ phải còn nằm trong đúng thẻ cha của nó; nếu không thì giữ nguyên câu gốc còn hơn làm hỏng trang.
    const fits = (list: Piece[], parent: Node): boolean => list.every((p) => p.slot < 0 || (unit.slots[p.slot]?.parentNode === parent && fits(p.kids, unit.slots[p.slot]!)));
    if (!fits(pieces, unit.parent)) return;
    fill(unit.parent, unit.nodes, pieces, unit.slots, new Set());
  }

  // ---- Theo dõi trang thay đổi ------------------------------------------------

  const observer = new MutationObserver(changed);
  const WATCH: MutationObserverInit = { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label'] };

  function observe(root: ShadowRoot): void {
    if (shadows.has(root)) return;
    shadows.add(root);
    observer.observe(root, WATCH);
  }

  function changed(records: MutationRecord[]): void {
    if (!active) return;
    for (const { target: node, type } of records) {
      if (type === 'characterData' && settled(node)) continue;
      let box = isText(node) ? node.parentNode : node;
      while (box && isElement(box) && INLINE.has(tagOf(box)) && box.parentNode) box = box.parentNode;
      if (box && (isElement(box) || box instanceof ShadowRoot)) dirty.add(box);
    }
    if (dirty.size && !dirtyTimer) dirtyTimer = window.setTimeout(rescan, 150);
  }

  function rescan(): void {
    dirtyTimer = 0;
    if (!active) return;
    const boxes = [...dirty];
    dirty.clear();
    for (const box of boxes) {
      if (!box.isConnected || boxes.some((other) => other !== box && other.contains(box))) continue;
      if (isElement(box) && closestRefused(box)) continue;
      if (order.has(box) && !Array.from(box.childNodes).every(settled)) unorder(box);
      collect(box);
    }
    observer.takeRecords();
    if (pending.size) wake?.();
  }

  const closestRefused = (el: Element): boolean => {
    for (let at: Element | null = el; at; at = at.parentElement) if (refuses(at)) return true;
    return false;
  };

  // ---- Giao với bên ngoài -----------------------------------------------------

  function take(): PageItem[] {
    changed(observer.takeRecords());
    const edge = innerHeight * 1.5;
    const ranked: { unit: Unit; rank: number }[] = [];
    for (const unit of pending.values()) {
      const at = unit.nodes[0]!;
      if (!at.isConnected) {
        pending.delete(unit.id);
        continue;
      }
      const box = (isElement(unit.parent) ? unit.parent : (unit.parent as ShadowRoot).host).getBoundingClientRect();
      const near = box.height > 0 && box.bottom > 0 && box.top < edge;
      ranked.push({ unit, rank: (near ? 0 : box.height > 0 && box.top > 0 ? 1 : 2) + (unit.attribute ? 0.5 : 0) });
    }
    ranked.sort((a, b) => a.rank - b.rank || a.unit.id - b.unit.id);
    const batch: PageItem[] = [];
    let letters = 0;
    const chosen = new Set<string>();
    for (const { unit } of ranked) {
      // Chữ lặp lại trong cùng một trang chỉ gửi đi một lần.
      const known = cache.get(unit.html);
      if (known !== undefined) {
        pending.delete(unit.id);
        apply(unit, known);
        continue;
      }
      if (chosen.has(unit.html)) continue;
      if (batch.length && letters + unit.html.length > BATCH_LETTERS) break;
      letters += unit.html.length;
      chosen.add(unit.html);
      pending.delete(unit.id);
      sent.set(unit.id, unit);
      batch.push({ id: unit.id, html: unit.html });
    }
    observer.takeRecords();
    return batch;
  }

  function restoreIn(root: Node): void {
    unorder(root);
    const visit = (node: Node): void => {
      if (isText(node)) {
        const known = done.get(node);
        if (known && known.translated === node.data) node.data = known.original;
        done.delete(node);
      } else if (isElement(node)) {
        for (const [name, value] of attributesDone.get(node) ?? []) if (node.getAttribute(name) === value.translated) node.setAttribute(name, value.original);
        attributesDone.delete(node);
      }
      node.childNodes.forEach(visit);
    };
    visit(root);
  }

  const ready = (): boolean => !active || (pending.size > 0 && !document.hidden);

  scope.webcrmTranslator = {
    probe() {
      const long: string[] = [];
      const short: string[] = [];
      let size = 0;
      const walker = document.createTreeWalker(document.body ?? document, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) =>
        isElement(node) ? (SKIP.has(tagOf(node)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT);
      for (let steps = 0; size < 4000 && steps < 20_000 && walker.nextNode(); steps++) {
        const text = sourceOf(walker.currentNode as Text).replace(/\s+/g, ' ').trim();
        if (!WORD.test(text)) continue;
        // Chữ Hán, Nhật, Hàn nói được nhiều hơn với ít ký tự hơn.
        if (text.length >= 40 || (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0) >= 12) {
          long.push(text.slice(0, 800));
          size += Math.min(800, text.length);
        } else if (short.length < 300) short.push(text);
      }
      return {
        lang: document.documentElement?.lang || document.querySelector('meta[http-equiv="content-language" i]')?.getAttribute('content') || '',
        // Câu dài nói đúng ngôn ngữ của trang hơn là tên các mục trong menu.
        text: (size >= 80 ? long : [...long, ...short]).join('\n').slice(0, 5000),
        refuses: document.documentElement?.getAttribute('translate') === 'no' || document.querySelector('meta[name="google" i][content="notranslate" i]') !== null
      };
    },
    start(from, wanted) {
      if (active) return;
      if (wanted !== target) cache.clear();
      target = wanted;
      latin = !OTHER_LETTERS.has(from);
      // Trang khai sai ngôn ngữ của chính nó thì các lời khai bên trong cũng không đáng tin.
      own = base(document.documentElement.lang) === base(from) ? base(from) : '';
      active = true;
      if (!document.body) return;
      collect(document.body);
      observer.observe(document.documentElement, WATCH);
      for (const root of shadows) observer.observe(root, WATCH);
      observer.takeRecords();
    },
    async next(wait) {
      while (wait && !ready()) {
        await new Promise<void>((resolve) => {
          wake = resolve;
          document.addEventListener('visibilitychange', () => resolve(), { once: true });
        });
        wake = null;
      }
      return active ? take() : null;
    },
    put(items) {
      if (!active) return;
      changed(observer.takeRecords());
      for (const { id, html } of items) {
        const unit = sent.get(id);
        sent.delete(id);
        if (!unit || html === null) continue;
        if (cache.size < MAX_CACHE) cache.set(unit.html, html);
        if (!unit.attribute) {
          // Trang đã sửa đoạn này trong lúc chờ: lượt quét sau sẽ dịch lại từ chữ mới.
          if (unit.nodes.some((n) => n.parentNode !== unit.parent)) continue;
          const slots: Element[] = [];
          const box = isElement(unit.parent) ? unit.parent : (unit.parent as ShadowRoot).host;
          const keepSpaces = /^(pre|break-spaces)/.test(getComputedStyle(box).whiteSpace);
          if (unit.nodes.map((n) => serialize(n, slots, keepSpaces)).join('') !== unit.html) continue;
          unit.slots = slots;
        }
        apply(unit, html);
      }
      observer.takeRecords();
    },
    restore() {
      if (!active) return;
      active = false;
      observer.disconnect();
      pending.clear();
      sent.clear();
      dirty.clear();
      restoreIn(document.documentElement);
      for (const root of shadows) restoreIn(root);
      wake?.();
    }
  };
}
