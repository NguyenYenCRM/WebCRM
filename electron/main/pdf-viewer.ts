import { webContents, type WebContents, type WebFrameMain } from 'electron';

/** Trình đọc PDF là một tiện ích có sẵn trong Chromium, mã của nó cố định. */
const VIEWER = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';

/**
 * Trình đọc nạp nội dung PDF vào khung con của chính nó. Chỉ cho phép đúng trường hợp đó:
 * website tự nhúng địa chỉ của tiện ích thì khung cha là website, nên vẫn bị chặn.
 */
export function isPdfContent(parentUrl: string | undefined, url: string): boolean {
  return parentUrl?.startsWith(VIEWER) === true && url.startsWith(VIEWER);
}

/** Quy tắc chung cho phép nhúng khung của tiện ích, nhưng trình đọc PDF thì website không được tự nhúng. */
export const isPdfViewer = (url: string): boolean => url.startsWith(VIEWER);

/** Khung của trình đọc khi cả trang là một file PDF; rỗng với trang thường, kể cả trang có nhúng PDF. */
function viewersOf(contents: WebContents): WebFrameMain[] {
  const isViewer = (frame: WebFrameMain): boolean => frame.url.startsWith(VIEWER);
  const inside = contents.mainFrame.frames.filter(isViewer);
  if (inside.length > 0) return inside;
  // Electron 32 đặt trình đọc trong một webContents riêng và không cho biết nó thuộc tab nào, nên nhận ra bằng địa chỉ file.
  // Hai tab mở cùng một file thì thu phóng cùng nhau, như thu phóng theo website.
  return webContents.getAllWebContents().filter((w) => w.getType() === 'remote').map((w) => w.mainFrame)
    .filter((frame) => isViewer(frame) && frame.frames[0]?.url === contents.getURL());
}

export function showsPdf(contents: WebContents): boolean {
  return viewersOf(contents).length > 0;
}

export function zoomPdf(contents: WebContents, change: 'in' | 'out' | 'reset'): void {
  const call = { in: 'zoomIn()', out: 'zoomOut()', reset: 'setZoom(1)' }[change];
  for (const frame of viewersOf(contents)) {
    frame.executeJavaScript(`document.querySelector('pdf-viewer').viewport.${call}`).catch((error: unknown) => {
      console.error('[webcrm] Không thu phóng được PDF:', error);
    });
  }
}
