import type { Session, WebContents } from 'electron';
import readability from '@mozilla/readability/Readability.js?raw';
import type { ReaderArticle, ReaderBlock, ReaderRun } from '../../../shared/tools';
import { isWebUrl } from '../navigation-manager';
import { readLimited } from '../read-limited';

const WORLD = 1017;
const MAX_BLOCKS = 4000;
const MAX_TEXT = 1_000_000;
const MAX_IMAGE_BYTES = 6_000_000;
const MIN_TEXT = 200;
const IMAGE = /^image\/(jpeg|png|webp|gif|avif)$/;
const TEXT_BLOCKS = ['heading', 'text', 'quote', 'item'] as const;

/**
 * Chạy trong thế giới tách biệt của trang: đọc được DOM nhưng mã của trang không can thiệp được.
 * Kết quả chỉ là chữ và địa chỉ, không có HTML, nên giao diện không bao giờ chạy gì của website.
 */
const SCRIPT = `(() => {
  ${readability}
  const article = new Readability(document.cloneNode(true), { serializer: (node) => node, charThreshold: ${MIN_TEXT} }).parse();
  if (!article || !article.content) return null;
  const blocks = [];
  let runs = [];
  const BLOCK = /^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|ASIDE|FIGURE|FIGCAPTION|UL|OL|DL|DT|DD|TABLE|THEAD|TBODY|TR|ADDRESS|HR|DETAILS|SUMMARY)$/;
  const flush = (type) => {
    while (runs.length && !runs[0].text.trim()) runs.shift();
    while (runs.length && !runs.at(-1).text.trim()) runs.pop();
    if (runs.length) blocks.push({ type, runs });
    runs = [];
  };
  const walk = (node, type, style) => {
    if (node.nodeType === 3) {
      const text = node.nodeValue.replace(/\\s+/g, ' ');
      if (text && !(text === ' ' && (!runs.length || runs.at(-1).text.endsWith(' ')))) runs.push({ text, ...style });
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toUpperCase();
    const inside = (type, style) => { for (const child of node.childNodes) walk(child, type, style); };
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG') return;
    if (tag === 'BR') return flush(type);
    if (tag === 'IMG') {
      const src = node.currentSrc || node.src;
      if (!/^https?:/.test(src)) return;
      flush(type);
      blocks.push({ type: 'image', alt: node.alt || '', src });
      return;
    }
    if (tag === 'PRE') {
      flush(type);
      blocks.push({ type: 'code', text: node.textContent });
      return;
    }
    const next = /^H[1-6]$/.test(tag) ? 'heading' : tag === 'BLOCKQUOTE' ? 'quote' : tag === 'LI' ? 'item' : null;
    if (next || BLOCK.test(tag)) {
      flush(type);
      inside(next ?? type, style);
      return flush(next ?? type);
    }
    if (tag === 'TD' || tag === 'TH') {
      if (runs.length) runs.push({ text: ' | ' });
      return inside(type, style);
    }
    const own = { ...style };
    if (tag === 'B' || tag === 'STRONG') own.bold = true;
    if (tag === 'I' || tag === 'EM' || tag === 'CITE') own.italic = true;
    if (tag === 'A' && /^https?:/.test(node.href)) own.href = node.href;
    inside(type, own);
  };
  walk(article.content, 'text', {});
  flush('text');
  return { title: article.title, byline: article.byline, site: article.siteName, lang: article.lang || document.documentElement.lang, blocks };
})()`;

const str = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max).trim() : '');
type Raw = Record<string, unknown>;
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter((v): v is Raw => typeof v === 'object' && v !== null) : []);

export interface ReaderPage {
  article: ReaderArticle;
  /** Địa chỉ ảnh theo vị trí khối; giao diện không cần biết. */
  images: Map<number, string>;
}

/** Kiểm tra lại từng phần của kết quả; xuất riêng để kiểm thử. */
export function toReaderPage(value: unknown): ReaderPage | null {
  const [raw] = list([value]);
  if (!raw) return null;
  const blocks: ReaderBlock[] = [];
  const images = new Map<number, string>();
  let length = 0;
  for (const block of list(raw['blocks']).slice(0, MAX_BLOCKS)) {
    const type = TEXT_BLOCKS.find((t) => t === block['type']);
    if (block['type'] === 'image' && typeof block['src'] === 'string' && isWebUrl(block['src'])) {
      images.set(blocks.length, block['src']);
      blocks.push({ type: 'image', alt: str(block['alt'], 500) });
    } else if (block['type'] === 'code' && typeof block['text'] === 'string') {
      length += block['text'].length;
      blocks.push({ type: 'code', text: block['text'].slice(0, 50_000) });
    } else if (type) {
      const runs = list(block['runs']).flatMap(({ text, bold, italic, href }): ReaderRun[] => {
        if (typeof text !== 'string' || !text) return [];
        length += text.length;
        return [{ text, ...(bold === true ? { bold } : {}), ...(italic === true ? { italic } : {}), ...(typeof href === 'string' && isWebUrl(href) ? { href } : {}) }];
      });
      if (runs.length) blocks.push({ type, runs });
    }
    if (length > MAX_TEXT) break;
  }
  if (length < MIN_TEXT) return null;
  return { article: { title: str(raw['title'], 500), byline: str(raw['byline'], 300), site: str(raw['site'], 200), lang: str(raw['lang'], 35), blocks }, images };
}

export async function readPage(contents: WebContents): Promise<ReaderPage | null> {
  try {
    return toReaderPage(await contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: SCRIPT }]));
  } catch (error) {
    console.error('[webcrm] Không đọc được bài:', error);
    return null;
  }
}

export async function readerImage(session: Session, url: string): Promise<string | null> {
  try {
    const response = await session.fetch(url, { signal: AbortSignal.timeout(20_000) });
    const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!response.ok || !IMAGE.test(type)) return null;
    return `data:${type};base64,${(await readLimited(response, MAX_IMAGE_BYTES)).toString('base64')}`;
  } catch {
    return null;
  }
}
