import type { ProfileContext } from './profile-context';
import { DataError } from './errors';
import type { BookmarksRepository, BookmarkTree } from './repositories/bookmarks';

/** Định dạng "Netscape Bookmark File" mà Chrome, Edge, Firefox và Safari đều nhập và xuất. */

interface ParsedFolder {
  type: 'folder';
  title: string;
  isToolbar: boolean;
  createdAt?: number;
  children: ParsedNode[];
}

interface ParsedLink {
  type: 'link';
  title: string;
  url: string;
  icon: string | null;
  createdAt?: number;
}

type ParsedNode = ParsedFolder | ParsedLink;

export interface ImportResult {
  bookmarks: number;
  folders: number;
  /** Đã có sẵn cùng tên, cùng địa chỉ, trong cùng thư mục. */
  duplicates: number;
  /** Địa chỉ không lưu được, ví dụ javascript: hoặc place: của Firefox. */
  unsupported: number;
}

const MAX_FILE = 50_000_000;
const MAX_DEPTH = 100;

export function parseBookmarkHtml(html: string): ParsedNode[] {
  if (typeof html !== 'string' || html.length > MAX_FILE) {
    throw new DataError('VALIDATION', 'File dấu trang không hợp lệ hoặc quá lớn.');
  }
  if (!/<DL[\s>]/i.test(html)) {
    throw new DataError('VALIDATION', 'File này không phải file dấu trang HTML.');
  }

  const root: ParsedFolder = { type: 'folder', title: '', isToolbar: false, children: [] };
  const stack: ParsedFolder[] = [root];
  let pending: ParsedFolder | null = null; // <H3> vừa đọc, đang chờ <DL> của nó
  let depth = 0;
  const tags = /<(\/?)(DL|H3|A)((?:\s+(?:"[^"]*"|'[^']*'|[^'">])*)?)>/gi;

  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    const closing = match[1] === '/';
    const name = match[2]!.toUpperCase();
    if (name === 'DL') {
      if (!closing) {
        depth += 1;
        if (depth > MAX_DEPTH) throw new DataError('VALIDATION', 'File dấu trang có quá nhiều cấp thư mục.');
        stack.push(pending ?? stack.at(-1)!);
        pending = null;
      } else if (stack.length > 1) {
        depth -= 1;
        stack.pop();
        pending = null;
      }
      continue;
    }
    if (closing) continue;

    const attributes = parseAttributes(match[3] ?? '');
    const end = indexOfTag(html, `</${name}`, tags.lastIndex);
    const title = decodeEntities(html.slice(tags.lastIndex, end).replace(/<[^>]*>/g, '')).trim();
    tags.lastIndex = end;
    const seconds = Number(attributes.get('add_date'));
    const created = Number.isSafeInteger(seconds) && seconds > 0 ? { createdAt: toMillis(seconds) } : {};

    if (name === 'H3') {
      pending = {
        type: 'folder',
        title,
        isToolbar: attributes.get('personal_toolbar_folder')?.toLowerCase() === 'true',
        children: [],
        ...created,
      };
      stack.at(-1)!.children.push(pending);
    } else {
      stack.at(-1)!.children.push({
        type: 'link',
        title,
        url: attributes.get('href') ?? '',
        icon: attributes.get('icon') ?? attributes.get('icon_uri') ?? null,
        ...created,
      });
    }
  }
  return root.children;
}

/** Tìm thẻ đóng gần nhất, không phân biệt hoa thường; thiếu thẻ đóng thì dừng ở thẻ kế tiếp. */
function indexOfTag(html: string, tag: string, from: number): number {
  const search = new RegExp(`${tag}|<D[TL]\\b|</DL`, 'gi');
  search.lastIndex = from;
  return search.exec(html)?.index ?? html.length;
}

function parseAttributes(source: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of source.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    result.set(match[1]!.toLowerCase(), decodeEntities(match[2] ?? match[3] ?? match[4] ?? ''));
  }
  return result;
}

/** Chuẩn là giây; một số công cụ xuất mili giây hoặc micro giây. */
function toMillis(value: number): number {
  if (value > 1e14) return Math.floor(value / 1000);
  return value > 1e11 ? value : value * 1000;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

function decodeEntities(value: string): string {
  return value.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (whole, hex, decimal, name) => {
    if (name) return NAMED[String(name).toLowerCase()] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

export function encodeEntities(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Nhập trọn file trong một giao dịch: lỗi giữa chừng thì không có gì thay đổi.
 * Thư mục thanh dấu trang của file nhập vào thanh dấu trang; phần còn lại vào "Dấu trang khác".
 * Thư mục cùng tên được gộp, nên nhập lại cùng một file không tạo bản trùng.
 */
export function importBookmarks(ctx: ProfileContext, bookmarks: BookmarksRepository, html: string): ImportResult {
  const nodes = parseBookmarkHtml(html);
  const result: ImportResult = { bookmarks: 0, folders: 0, duplicates: 0, unsupported: 0 };

  const importInto = (folderId: number, children: ParsedNode[]): void => {
    if (children.length === 0) return;
    const folders = new Map<string, number>();
    const links = new Set<string>();
    for (const node of bookmarks.children(folderId)) {
      if (node.type === 'folder') folders.set(node.title, node.id);
      else links.add(`${node.url}\n${node.title}`);
    }
    for (const child of children) {
      if (child.type === 'folder') {
        if (child.isToolbar) {
          importInto(bookmarks.root('bar').id, child.children);
          continue;
        }
        const title = child.title || 'Thư mục không tên';
        let id = folders.get(title);
        if (id === undefined) {
          id = bookmarks.createFolder({ title, parentId: folderId, createdAt: child.createdAt }).id;
          folders.set(title, id);
          result.folders += 1;
        }
        importInto(id, child.children);
        continue;
      }
      try {
        const normalizedUrl = new URL(child.url).href;
        if (links.has(`${normalizedUrl}\n${child.title || normalizedUrl}`)) {
          result.duplicates += 1;
          continue;
        }
        const added = bookmarks.add({
          url: child.url,
          title: child.title,
          folderId,
          faviconUrl: child.icon,
          createdAt: child.createdAt,
        });
        links.add(`${added.url}\n${added.title}`);
        result.bookmarks += 1;
      } catch (error) {
        const badUrl = error instanceof TypeError || (error instanceof DataError && error.code === 'VALIDATION');
        if (!badUrl) throw error;
        result.unsupported += 1;
      }
    }
  };

  ctx.db.transaction(() => importInto(bookmarks.root('other').id, nodes));
  return result;
}

export function exportBookmarks(bookmarks: BookmarksRepository): string {
  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file.',
    '     It will be read and overwritten.',
    '     DO NOT EDIT! -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];
  const seconds = (time: number) => Math.floor(time / 1000);

  const writeFolder = (folder: BookmarkTree, indent: string): void => {
    const toolbar = folder.kind === 'bar' ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
    lines.push(
      `${indent}<DT><H3 ADD_DATE="${seconds(folder.createdAt)}"${toolbar}>${encodeEntities(folder.title)}</H3>`,
      `${indent}<DL><p>`,
    );
    writeChildren(folder, `${indent}    `);
    lines.push(`${indent}</DL><p>`);
  };

  const writeChildren = (folder: BookmarkTree, indent: string): void => {
    for (const child of folder.children) {
      if (child.type === 'folder') {
        writeFolder(child, indent);
        continue;
      }
      const icon = child.faviconUrl
        ? ` ${child.faviconUrl.startsWith('data:') ? 'ICON' : 'ICON_URI'}="${encodeEntities(child.faviconUrl)}"`
        : '';
      lines.push(
        `${indent}<DT><A HREF="${encodeEntities(child.url)}" ADD_DATE="${seconds(child.createdAt)}"${icon}>${encodeEntities(child.title)}</A>`,
      );
    }
  };

  for (const folder of bookmarks.tree()) {
    if (folder.kind === 'bar') writeFolder(folder, '    ');
    else writeChildren(folder, '    '); // Như Chrome: "Dấu trang khác" nằm thẳng ở gốc.
  }
  lines.push('</DL><p>', '');
  return lines.join('\n');
}
