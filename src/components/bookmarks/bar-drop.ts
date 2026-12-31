import { create } from 'zustand';
import type { PageLink } from '../../../shared/library';

/** Chỗ sẽ thả trên thanh dấu trang: vào thư mục `inside`, hoặc chèn ở vị trí `index` của thanh. */
export interface BarTarget {
  folderId: number;
  index?: number;
}

const TITLE_LENGTH = 1000;
const isWeb = (url: string): boolean => /^https?:/i.test(url) && URL.canParse(url);

/** Kéo thả của trình duyệt (ổ khóa, liên kết) và kéo tab dùng chung một chỗ đánh dấu. */
export const useBarDrop = create<{ target: BarTarget | null }>(() => ({ target: null }));

export function markTarget(target: BarTarget | null): void {
  const old = useBarDrop.getState().target;
  if (old?.folderId !== target?.folderId || old?.index !== target?.index) useBarDrop.setState({ target });
}

/** null khi con trỏ không nằm trên thanh dấu trang. */
export function targetAt(x: number, y: number): BarTarget | null {
  const bar = document.querySelector<HTMLElement>('[data-bar-id]');
  if (!bar) return null;
  const area = bar.getBoundingClientRect();
  if (x < area.left || x > area.right || y < area.top || y > area.bottom) return null;
  let index = 0;
  for (const item of bar.querySelectorAll<HTMLElement>('[data-bar-item]')) {
    const { left, width } = item.getBoundingClientRect();
    const ratio = (x - left) / width;
    const folder = item.dataset['folderId'];
    if (folder && ratio > 0.25 && ratio < 0.75) return { folderId: Number(folder) };
    if (ratio >= 0.5) index++;
  }
  return { folderId: Number(bar.dataset['barId']), index };
}

export function savePage(page: PageLink, target: BarTarget): void {
  if (!isWeb(page.url)) return;
  void window.webcrm.bookmarks.addPage({ url: page.url, title: page.title.slice(0, TITLE_LENGTH) }, target.folderId, target.index);
}

export const hasPage = (data: DataTransfer): boolean => data.types.includes('text/uri-list');

export function writePage(data: DataTransfer, { url, title }: PageLink): void {
  const link = document.createElement('a');
  link.href = url;
  link.textContent = title;
  data.effectAllowed = 'copyLink';
  data.setData('text/uri-list', url);
  data.setData('text/plain', url);
  data.setData('text/html', link.outerHTML);
}

/** Đọc trang đang kéo. Dữ liệu có thể đến từ website nên chỉ lấy chữ và địa chỉ http(s). */
export function readPage(data: DataTransfer): PageLink | null {
  const url = data.getData('text/uri-list').split(/\r?\n/).find((line) => line && !line.startsWith('#'))?.trim() ?? '';
  if (!isWeb(url)) return null;
  const html = new DOMParser().parseFromString(data.getData('text/html'), 'text/html');
  return { url, title: html.querySelector('a')?.textContent?.replace(/\s+/g, ' ').trim() ?? '' };
}
