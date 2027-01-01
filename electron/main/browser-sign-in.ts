import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SyncError } from '../../shared/sync/supabase';

const WAIT_MS = 5 * 60_000;
const page = (title: string, text: string): string => `<!doctype html><html lang="vi"><meta charset="utf-8"><title>WebCRM</title>
<body style="font:16px system-ui;display:grid;place-items:center;height:90vh;text-align:center"><div><h1>${title}</h1><p>${text}</p></div></body></html>`;

/**
 * Đăng nhập Google, Microsoft trong trình duyệt mặc định của máy, vì họ không cho đăng nhập bên trong ứng dụng, và ở đó người dùng thường đã đăng nhập sẵn.
 * Trình duyệt trả mã về một cổng chỉ nghe trên chính máy này. Mã chỉ đổi được phiên khi có `verifier`, thứ không rời khỏi ứng dụng (PKCE).
 */
export async function signInWithBrowser(
  address: (redirect: string, challenge: string) => string, open: (url: string) => Promise<void>, cancel: AbortSignal
): Promise<{ code: string; verifier: string }> {
  const verifier = randomBytes(32).toString('base64url');
  const path = `/${randomBytes(16).toString('hex')}`;
  const server = createServer();
  try {
    await new Promise<void>((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
    const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;
    const answered = new Promise<string>((done, fail) => {
      const stop = (): void => fail(new SyncError('Đã hủy đăng nhập.', 'input'));
      if (cancel.aborted) stop();
      cancel.addEventListener('abort', stop, { once: true });
      setTimeout(() => fail(new SyncError('Chờ đăng nhập quá lâu. Hãy bấm lại.', 'input')), WAIT_MS).unref();
      server.on('request', (request, response) => {
        const url = new URL(request.url ?? '/', redirect);
        if (request.method !== 'GET' || url.pathname !== path) return void response.writeHead(404).end();
        const code = url.searchParams.get('code');
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', connection: 'close' })
          .end(code ? page('Đã đăng nhập', 'Bạn có thể đóng trang này và quay lại WebCRM.') : page('Chưa đăng nhập được', 'Hãy quay lại WebCRM và thử lại.'));
        if (code) done(code);
        else fail(new SyncError('Chưa đăng nhập được. Hãy thử lại.', 'input'));
      });
    });
    answered.catch(() => undefined); // Có thể hỏng trước khi mở xong trình duyệt.
    await open(address(redirect, createHash('sha256').update(verifier).digest('base64url')));
    return { code: await answered, verifier };
  } finally {
    server.close();
  }
}
