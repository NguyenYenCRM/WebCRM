/** Website thử cho máy giả lập Android và iPhone. Chạy: node mobile/tests/site-server.mjs [cổng] */
import { createServer } from 'node:http';

const page = (title, body) => `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>body{font:20px sans-serif;padding:16px}a,button{display:block;margin:22px 0;font-size:22px}</style><h1>${title}</h1>${body}`;
const pages = {
  '/a': () => page('Trang A', '<a href="/b">Sang trang B</a><a href="/b" target="_blank">Mở B ở tab mới</a><a href="/file">Tải file thử</a><button onclick="alert(\'Xin chào\')">Hiện hộp thoại</button><a href="/chuyen">Sang trang xấu</a><p id="cau">Bình an cho các con.</p>'),
  '/b': () => page('Trang B', '<p>Nội dung trang B</p>'),
  '/tu-mo': () => page('Trang tự mở', '<script>setTimeout(()=>{document.title=window.open("/b")?"Mở được":"Bị chặn"},300)</script>'),
  '/cookie': (req) => page(/bi-mat=1/.test(req.headers.cookie ?? '') ? 'Đã có cookie' : 'Chưa có cookie', `<p>${typeof req.headers['user-agent']}</p>`),
  '/ung-dung': (req) => page('Thông tin', `<pre id="ua">${(req.headers['user-agent'] ?? '').replace(/</g, '')}</pre><p id="cau-noi"></p><script>document.getElementById('cau-noi').textContent='cầu nối: '+[typeof window.webcrmPort,typeof window.webkit?.messageHandlers?.webcrm].join()+[window.webcrmPage,window.webcrmReceive,window.webkit?.messageHandlers?.webcrmPage].filter(Boolean).map(()=>' LỘ').join('')</script>`),
  // Hai cách chặn: file quảng cáo không được tải, và hộp quảng cáo có sẵn trong trang bị ẩn.
  '/quang-cao': () => page('Trang có quảng cáo', '<div class="adsbygoogle-box">Hộp quảng cáo</div><p id="kq"></p><script>const anh=new Image(),bao=(t)=>()=>{document.getElementById("kq").textContent=t};anh.onload=bao("File quảng cáo đã tải");anh.onerror=bao("File quảng cáo bị chặn");anh.src="/anh/x-banner-ads-1.gif"</script>'),
  '/dang-nhap': () => page('Đăng nhập', '<form action="/da-vao" method="post"><input name="username" aria-label="Tên" style="font-size:22px"><br><br><input name="password" type="password" aria-label="Mật khẩu" style="font-size:22px"><button>Vào</button></form>'),
  '/da-vao': () => page('Đã vào', '<p>Chào mừng bạn đã vào.</p>'),
  '/tieng-anh': () => page('News', '<p id="tin">Pope Leo invited everyone to pray for peace in the world during the general audience on Wednesday morning.</p><p>He greeted the young people who came from many countries.</p>').replace('lang="vi"', 'lang="en"')
};
createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/file') {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="thu-tai.bin"', 'Content-Length': 300_000 });
    return res.end(Buffer.alloc(300_000, 7));
  }
  if (path === '/anh/x-banner-ads-1.gif') return res.writeHead(200, { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' }).end(Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64'));
  if (path === '/chuyen') return res.writeHead(302, { Location: 'http://xnxx.com/' }).end();
  const body = pages[path]?.(req);
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  if (path === '/cookie') headers['Set-Cookie'] = 'bi-mat=1; Max-Age=3600; Path=/';
  res.writeHead(body ? 200 : 404, headers);
  res.end(body ?? page('Không có trang', ''));
}).listen(Number(process.argv[2] ?? 8123), '0.0.0.0', () => console.log('Website thử đã chạy'));
