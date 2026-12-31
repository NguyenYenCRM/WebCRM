import { app, session } from 'electron';

const TIMEOUT_MS = 120_000;
const MAX_CRX = 200 * 1024 * 1024;

/** Tải gói .crx từ máy chủ cập nhật của Chrome Web Store, không gửi cookie nào của người dùng. */
export async function downloadCrx(id: string): Promise<Buffer> {
  // Kiểm thử dùng máy chủ giả lập; bản đã đóng gói không nhận địa chỉ khác.
  const server = (!app.isPackaged && process.env['WEBCRM_STORE_URL']) || 'https://clients2.google.com/service/update2/crx';
  const query = new URLSearchParams({
    response: 'redirect', acceptformat: 'crx2,crx3', prodversion: process.versions.chrome, x: `id=${id}&installsource=ondemand&uc`
  });
  let response: Response;
  try {
    response = await session.fromPartition('webcrm-store').fetch(`${server}?${query}`, { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error('Không kết nối được với Chrome Web Store. Hãy kiểm tra mạng rồi thử lại.');
  }
  if (response.status === 204 || response.status === 404) throw new Error('Chrome Web Store không có tiện ích này, hoặc nó không dành cho phiên bản Chrome bên trong WebCRM.');
  if (!response.ok || !response.body) throw new Error(`Chrome Web Store báo lỗi ${response.status}.`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > MAX_CRX) {
      void reader.cancel();
      throw new Error('Gói tiện ích quá lớn.');
    }
    chunks.push(value);
  }
}
