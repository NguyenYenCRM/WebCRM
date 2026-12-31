import type { WebContents } from 'electron';
import type { ProfileStore } from '../database';

/**
 * Ghi lịch sử của một tab. Gọi một lần cho mỗi WebContentsView, ngay sau khi tạo.
 * Trả về hàm gỡ bỏ (không bắt buộc gọi khi tab bị hủy).
 */
export function recordHistory(contents: WebContents, store: ProfileStore): () => void {
  // Hai lớp bảo vệ: store của phiên ẩn danh không ghi, và session trong bộ nhớ cũng không được ghi.
  if (store.isPrivate || !contents.session.isPersistent()) return () => {};

  let visitId: number | null = null;
  let lastUrl = '';

  const visit = (url: string, title: string) => {
    if (url === lastUrl) return; // Tải lại trang không phải một lượt truy cập mới.
    lastUrl = url;
    visitId = null;
    // Xem mã nguồn báo về địa chỉ của trang gốc, nhưng không phải một lần truy cập.
    if (contents.getURL().startsWith('view-source:')) return;
    visitId = guard(() => store.history.record({ url, title })) ?? null;
  };
  const onNavigate = (_event: unknown, url: string) => visit(url, '');
  const onInPage = (_event: unknown, url: string, isMainFrame: boolean) => {
    if (isMainFrame) visit(url, contents.getTitle());
  };
  const onTitle = (_event: unknown, title: string) => {
    const id = visitId;
    if (id !== null) guard(() => store.history.updateVisit(id, { title }));
  };
  const onFavicon = (_event: unknown, favicons: string[]) => {
    const id = visitId;
    if (id !== null) guard(() => store.history.updateVisit(id, { faviconUrl: favicons[0] ?? null }));
  };

  contents.on('did-navigate', onNavigate);
  contents.on('did-navigate-in-page', onInPage);
  contents.on('page-title-updated', onTitle);
  contents.on('page-favicon-updated', onFavicon);
  return () => {
    if (contents.isDestroyed()) return;
    contents.off('did-navigate', onNavigate);
    contents.off('did-navigate-in-page', onInPage);
    contents.off('page-title-updated', onTitle);
    contents.off('page-favicon-updated', onFavicon);
  };
}

/** Không ghi được lịch sử thì người dùng vẫn phải duyệt web được. */
function guard<T>(work: () => T): T | undefined {
  try {
    return work();
  } catch (error) {
    console.error('[webcrm-data] Không ghi được lịch sử:', error);
    return undefined;
  }
}
