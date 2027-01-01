import { net, protocol, type Session } from 'electron';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { VIDEO_PLAYER } from '../../shared/news';
import { newsImage } from './news';
import { INTERNAL_TITLES, internalPage } from './internal-pages';

export const UI_URL = 'webcrm://ui/index.html';
const RENDERER_ROOT = join(__dirname, '../renderer');
const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
  "font-src 'self'", "connect-src 'self'", "form-action 'self'", `frame-src ${VIDEO_PLAYER}`, "base-uri 'none'", "frame-ancestors 'none'"
].join('; ');

/** Phải gọi trước khi app sẵn sàng. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'webcrm', privileges: { standard: true, secure: true, supportFetchAPI: true } }
  ]);
}

/**
 * Phục vụ giao diện điều khiển thay cho file://. Chỉ session của giao diện có trình xử lý này,
 * nên website trong session của hồ sơ không thể mở được giao diện.
 */
export function serveUi(session: Session): void {
  // YouTube đòi ứng dụng tự xưng tên qua Referer, thiếu thì trình phát báo lỗi 153.
  session.webRequest.onBeforeSendHeaders({ urls: [`${VIDEO_PLAYER}*`] }, ({ requestHeaders }, callback) => callback({ requestHeaders: { ...requestHeaders, Referer: 'https://com.webcrm.browser/' } }));
  const devServer = process.env['ELECTRON_RENDERER_URL'];
  session.protocol.handle('webcrm', async (request) => {
    const url = new URL(request.url);
    if (url.host !== 'ui' || request.method !== 'GET') return new Response(null, { status: 404 });
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return new Response(null, { status: 400 });
    }
    if (path === '/') path = '/index.html';
    if (path.startsWith('/news-image/')) {
      const image = await newsImage(path.slice('/news-image/'.length));
      // 204 cũng khiến thẻ img báo lỗi để hiện biểu tượng thay thế, mà không ghi lỗi vào bảng điều khiển.
      return withSafeHeaders(image ?? new Response(null, { status: 204 }));
    }
    if (devServer) return net.fetch(new URL(path + url.search, devServer).href);

    const file = normalize(join(RENDERER_ROOT, path));
    if (!file.startsWith(RENDERER_ROOT + sep)) return new Response(null, { status: 403 });
    try {
      return withSafeHeaders(await net.fetch(pathToFileURL(file).href));
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

function withSafeHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', CSP);
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(response.body, { status: response.status, headers });
}

/** Trang nội bộ trong tab chỉ là trang trống giữ chỗ; giao diện vẽ nội dung lên vùng đó. */
export function servePlaceholders(session: Session): void {
  session.protocol.handle('webcrm', (request) => {
    // Website không được fetch hay nhúng trang nội bộ, mà Electron 32 không tự chặn. Lệnh mở trang luôn xin text/html và
    // không có trang gửi đi. Không chặn bằng webRequest vì nó làm tê liệt các tiện ích chặn quảng cáo. Nội dung ở đây
    // chỉ là một tiêu đề cố định, không có dữ liệu nào của người dùng.
    if (!request.headers.get('accept')?.startsWith('text/html') || request.referrer.startsWith('http')) return Response.error();
    const page = internalPage(request.url);
    if (!page || request.method !== 'GET') return new Response(null, { status: 404 });
    return new Response(`<!doctype html><meta charset="utf-8"><title>${INTERNAL_TITLES[page]}</title>`, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" }
    });
  });
}
