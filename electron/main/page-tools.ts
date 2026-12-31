import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, dialog, type BaseWindow, type WebContents } from 'electron';

/** Mức thu phóng kế tiếp, theo các nấc quen thuộc của trình duyệt. */
const ZOOM_STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];

export function nextZoom(percent: number, direction: 'in' | 'out'): number {
  const next = direction === 'in' ? ZOOM_STEPS.find((z) => z > percent) : ZOOM_STEPS.findLast((z) => z < percent);
  return next ?? percent;
}

/** Tên file dùng được trên Windows và macOS, lấy từ tiêu đề trang. */
export function safeFileName(title: string): string {
  const clean = title.replace(/[\p{C}<>:"/\\|?*]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '');
  return !clean || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? 'trang-web' : clean;
}

/** Cho người dùng chọn các file PDF trên máy để mở trong tab. */
export async function choosePdfs(window: BaseWindow): Promise<string[]> {
  const { filePaths } = await dialog.showOpenDialog(window, {
    properties: ['openFile', 'multiSelections'], filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  return filePaths;
}

/** Trả về đường dẫn đã lưu, hoặc null khi người dùng hủy. */
export async function savePdf(window: BaseWindow, contents: WebContents): Promise<string | null> {
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    defaultPath: join(app.getPath('documents'), `${safeFileName(contents.getTitle())}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (canceled || !filePath || contents.isDestroyed()) return null;
  await writeFile(filePath, await contents.printToPDF({ printBackground: true, preferCSSPageSize: true }));
  return filePath;
}

/** Mở hộp thoại in của hệ điều hành. Trả về lỗi, hoặc null khi đã in hoặc người dùng hủy. */
export function printPage(contents: WebContents): Promise<string | null> {
  return new Promise((done) => {
    contents.print({ printBackground: true }, (success, reason) => {
      done(success || /cancel/i.test(reason) ? null : reason);
    });
  });
}
