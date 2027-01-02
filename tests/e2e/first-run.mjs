/**
 * Đo lần mở đầu tiên sau khi cài: cửa sổ hiện sau bao lâu, tiến trình chính có lúc nào đứng không, ứng dụng dùng bao nhiêu CPU.
 * Máy giả có sẵn Google Chrome với nhiều dấu trang, vì WebCRM tự lấy chúng ở lần mở đầu.
 * Dùng: node tests/e2e/first-run.mjs <file chạy> [thư mục ứng dụng, khi chạy bằng Electron chưa đóng gói]
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { randomBytes } from 'node:crypto';

const [binary, root] = process.argv.slice(2);
const SECONDS = Number(process.env.GIAY ?? 60);
const COUNT = Number(process.env.DAU_TRANG ?? 1500);
const SITES = Number(process.env.WEBSITE ?? 400);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function png(size) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + body.length);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 4 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  const rows = Buffer.concat(Array.from({ length: size }, () => Buffer.concat([Buffer.from([0]), randomBytes(size * 4)])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const icon = png(180);
const html = `<!doctype html><title>Trang</title><link rel="apple-touch-icon" href="/icon.png">${'<p>nội dung</p>'.repeat(10_000)}`;
const server = createServer((req, res) => {
  if (req.url === '/icon.png') res.setHeader('content-type', 'image/png').end(icon);
  else res.setHeader('content-type', 'text/html; charset=utf-8').end(html);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const { port } = server.address();

const work = mkdtempSync(join(tmpdir(), 'webcrm-lan-dau-'));
const browsers = join(work, 'trinh-duyet');
const chrome = join(browsers, { win32: 'Google/Chrome/User Data', darwin: 'Google/Chrome' }[process.platform] ?? 'google-chrome', 'Default');
mkdirSync(chrome, { recursive: true });
writeFileSync(join(chrome, 'Bookmarks'), JSON.stringify({
  roots: { bookmark_bar: { type: 'folder', name: 'Bar', children: Array.from({ length: COUNT }, (_, i) => ({ type: 'url', name: `Trang ${i}`, url: `http://trang${i % SITES}.thu:${port}/${i}`, date_added: '13380000000000000' })) } }
}));

const PORT = 9351;
const started = Date.now();
const child = spawn(resolve(binary), [...(root ? [resolve(root)] : []), `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(work, 'du-lieu')}`, '--host-resolver-rules=MAP *.thu 127.0.0.1', ...(process.env.THEM ?? '').split(' ').filter(Boolean)], {
  stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, WEBCRM_BROWSER_DATA: browsers }
});
const connect = async (url) => {
  const socket = new WebSocket(url);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  const waiting = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m.result); waiting.delete(m.id); };
  return (method, params = {}) => new Promise((done) => { waiting.set(++id, done); socket.send(JSON.stringify({ id, method, params })); });
};
const json = async (path) => (await fetch(`http://127.0.0.1:${PORT}/json/${path}`)).json();
let page;
while (!page) {
  page = await json('list').then((l) => l.find((p) => p.url.startsWith('webcrm://ui')), () => null);
  if (Date.now() - started > 120_000) throw new Error('Không mở được');
  await sleep(50);
}
const shown = Date.now() - started;
const ui = await connect(page.webSocketDebuggerUrl);
const main = await connect((await json('version')).webSocketDebuggerUrl);
const cpu = async () => {
  const { processInfo } = await main('SystemInfo.getProcessInfo');
  return Object.fromEntries(Map.groupBy(processInfo, (p) => p.type).entries().map(([type, list]) => [type, list.reduce((n, p) => n + p.cpuTime, 0)]));
};
const ask = (expression) => ui('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }).then((r) => r.result.value);
const delays = [];
let last = await cpu();
console.log(`Cửa sổ hiện sau ${shown} ms; CPU lúc đó ${JSON.stringify(last)}`);
for (let at = 0; at < SECONDS; at += 5) {
  const window = [];
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const from = performance.now();
    await ask('window.webcrm.getState().then(() => 1)');
    window.push(performance.now() - from);
    await sleep(20);
  }
  delays.push(...window);
  const now = await cpu();
  const used = Object.entries(now).map(([type, n]) => `${type} ${((n - (last[type] ?? 0)) / 5 * 100).toFixed(0)}%`).join(', ');
  last = now;
  console.log(`${String(at + 5).padStart(3)} giây: chờ lâu nhất ${Math.max(...window).toFixed(0)} ms, tổng lúc đứng trên 50 ms: ${window.filter((d) => d > 50).reduce((a, b) => a + b, 0).toFixed(0)} ms; CPU ${used}`);
}
const icons = await ask(`window.webcrm.bookmarks.tree().then((t) => JSON.stringify(t).split('data:image').length - 1)`).catch(() => '?');
console.log(`TỔNG: chờ lâu nhất ${Math.max(...delays).toFixed(0)} ms; đứng trên 50 ms cộng lại ${delays.filter((d) => d > 50).reduce((a, b) => a + b, 0).toFixed(0)} ms; CPU ${JSON.stringify(last)}; dấu trang có biểu tượng: ${icons}`);
void main('Browser.close');
await Promise.race([new Promise((done) => child.once('exit', done)), sleep(15_000)]);
if (process.platform === 'win32' && child.exitCode === null) execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
else child.kill('SIGKILL');
process.exit(0);
