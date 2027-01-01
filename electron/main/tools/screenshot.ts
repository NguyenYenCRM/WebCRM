import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, clipboard, ClipboardItem, dialog, type BaseWindow, type NativeImage, type WebContents } from 'electron';
import { safeFileName } from '../page-tools';

/** Chromium không vẽ được ảnh cao hơn mức này. */
const MAX_HEIGHT = 16_000;

/** Electron 32 (bản cho máy Mac cũ) còn dùng cách ghi cũ. */
async function copyImage(image: NativeImage): Promise<void> {
  const old = clipboard as unknown as { writeImage?(image: NativeImage): void };
  if (old.writeImage) return old.writeImage(image);
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }) })]);
}

/** Chụp cả trang, kể cả phần phải cuộn mới thấy. */
async function captureWhole(contents: WebContents): Promise<{ png: Buffer; cut: boolean }> {
  const { debugger: cdp } = contents;
  const attached = cdp.isAttached();
  if (!attached) cdp.attach('1.3');
  try {
    const { cssContentSize: size } = await cdp.sendCommand('Page.getLayoutMetrics') as { cssContentSize: { width: number; height: number } };
    const ratio = await contents.executeJavaScriptInIsolatedWorld(1018, [{ code: 'devicePixelRatio' }]) as number;
    const limit = Math.floor(MAX_HEIGHT / Math.max(1, ratio));
    const { data } = await cdp.sendCommand('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.min(Math.ceil(size.height), limit), scale: 1 }
    }) as { data: string };
    return { png: Buffer.from(data, 'base64'), cut: size.height > limit };
  } finally {
    if (!attached && !contents.isDestroyed() && cdp.isAttached()) cdp.detach();
  }
}

/** Trả về câu báo cho người dùng, hoặc null khi họ hủy. */
export async function takeScreenshot(window: BaseWindow, contents: WebContents, mode: 'visible' | 'whole' | 'copy'): Promise<string | null> {
  if (mode === 'copy') {
    await copyImage(await contents.capturePage());
    return 'Đã sao chép ảnh chụp. Bạn có thể dán vào nơi khác.';
  }
  const name = safeFileName(contents.getTitle());
  const { png, cut } = mode === 'whole' ? await captureWhole(contents) : { png: (await contents.capturePage()).toPNG(), cut: false };
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    defaultPath: join(app.getPath('pictures'), `${name}.png`), filters: [{ name: 'Ảnh PNG', extensions: ['png'] }]
  });
  if (canceled || !filePath) return null;
  await writeFile(filePath, png);
  return `Đã lưu ảnh chụp vào ${filePath}${cut ? '. Trang quá dài nên ảnh chỉ gồm phần đầu.' : ''}`;
}
