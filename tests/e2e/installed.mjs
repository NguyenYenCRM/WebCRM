/**
 * Mở bản WebCRM đã cài hoặc đã giải nén trên máy thật rồi kiểm tra các việc cơ bản.
 * Dùng: node tests/e2e/installed.mjs <file chạy> [thư mục ảnh]
 * Bộ cài đã khóa cổng gỡ lỗi Node nên đi qua cổng gỡ lỗi của Chromium.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [binary, shots = 'anh-chup'] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const { version } = JSON.parse(await (await import('node:fs/promises')).readFile('package.json', 'utf8'));

const server = createServer((_req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8').end('<!doctype html><title>Trang thử</title><h1>Xin chào từ trang thử</h1>');
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${server.address().port}/`;
const userData = mkdtempSync(join(tmpdir(), 'webcrm-'));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(what, probe, ms = 20_000) {
  const end = Date.now() + ms;
  let last;
  for (;;) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) { last = error; }
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}${last ? ` (${last.message})` : ''}`);
    await sleep(250);
  }
}

/** Ứng dụng treo trên Mac: ghi lại nó đang kẹt ở đâu. */
function diagnose(pid) {
  if (process.platform !== 'darwin') return;
  try {
    shoot('treo');
    console.log('Chữ trên màn hình:\n' + execFileSync('swift', ['tests/e2e/doc-chu.swift', resolve(shots, 'treo.png')], { encoding: 'utf8' }));
  } catch (error) { console.log(`Không đọc được màn hình: ${error.message}`); }
  try {
    const text = execFileSync('sample', [String(pid), '2'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1e8 });
    console.log(text.split('\n').slice(0, 90).join('\n'));
    console.log(execFileSync('ps', ['-axo', 'pid,ppid,etime,command'], { encoding: 'utf8' }).split('\n').filter((line) => /WebCRM|SecurityAgent|CoreServicesUIAgent/.test(line)).join('\n'));
  } catch (error) { console.log(`Không lấy được mẫu: ${error.message}`); }
}

/** Một phiên chạy ứng dụng, điều khiển giao diện qua giao thức của Chromium. */
async function open(port) {
  const started = Date.now();
  const child = spawn(resolve(binary), [`--remote-debugging-port=${port}`, `--user-data-dir=${userData}`], { stdio: ['ignore', 'inherit', 'inherit'] });
  let exit = null;
  child.on('exit', (code, signal) => { exit = `mã ${code}, tín hiệu ${signal}`; });
  child.on('error', (error) => { exit = error.message; });
  const target = await until('cửa sổ WebCRM', async () => {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    return pages.find((page) => page.url.startsWith('webcrm://ui'));
  }, Number(process.env.WEBCRM_CHO_MO ?? 120) * 1000).catch((error) => {
    if (!exit) diagnose(child.pid);
    throw new Error(`${error.message}; ứng dụng ${exit ? `đã thoát: ${exit}` : 'vẫn đang chạy'}`);
  });
  console.log(`Cửa sổ hiện sau ${((Date.now() - started) / 1000).toFixed(1)} giây`);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  const waiting = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  const evaluate = async (expression) => {
    const answer = await new Promise((done) => {
      waiting.set(++id, done);
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    if (answer.error || answer.result.exceptionDetails) throw new Error(JSON.stringify(answer.error ?? answer.result.exceptionDetails));
    return answer.result.result.value;
  };
  return {
    evaluate,
    state: () => evaluate('window.webcrm.getState()'),
    async close() {
      // Đóng như người dùng để phiên được lưu.
      const gone = new Promise((done) => child.once('exit', done));
      const browser = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      const control = new WebSocket(browser.webSocketDebuggerUrl);
      control.onopen = () => control.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      // Máy Mac bận có thể giữ ứng dụng lại tới lúc electron/main/quit-guard.ts buộc nó thoát.
      const closed = await Promise.race([gone.then(() => true), sleep(40_000).then(() => false)]);
      if (!closed) {
        diagnose(child.pid);
        child.kill('SIGKILL');
      }
      return closed;
    }
  };
}

function shoot(name) {
  const file = resolve(shots, `${name}.png`);
  try {
    if (process.platform === 'darwin') execFileSync('screencapture', ['-x', file]);
    else if (process.platform === 'win32') {
      execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;
        $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height;
        [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${file}')`]);
    } else execFileSync('import', ['-window', 'root', file]);
  } catch (error) { console.log(`Không chụp được ảnh ${name}: ${error.message}`); }
}

let failed = false;
try {
  const first = await open(9333);
  console.log('✓ Mở được, giao diện đã tải');
  const state = await until('trạng thái cửa sổ', async () => { const s = await first.state(); return s?.tabs.length && s; });
  assert.equal(await first.evaluate('window.webcrm.platform'), process.platform);
  assert.equal(state.tabs[0].page, 'newtab');
  await sleep(5000);
  assert.ok((await first.evaluate('document.body.innerText.length')) > 0, 'giao diện trống');
  console.log('Trang tab mới:', (await first.evaluate('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 400));
  shoot('1-tab-moi');
  await first.evaluate(`window.webcrm.navigate(${JSON.stringify(site)})`);
  await until('website mở xong', async () => (await first.state()).tabs.some((tab) => tab.title === 'Trang thử' && !tab.loading));
  console.log('✓ Mở được website');
  await sleep(1500);
  shoot('2-website');
  await until('lịch sử', async () => (await first.evaluate(`window.webcrm.history.list({ text: '', limit: 50 })`)).some((item) => item.url === site));
  console.log('✓ Ghi được lịch sử vào cơ sở dữ liệu');
  assert.ok(await first.close(), 'ứng dụng không thoát khi được đóng');
  console.log('✓ Thoát bình thường');
  const second = await open(9334);
  await until('tab được mở lại', async () => (await second.state()).tabs.some((tab) => tab.url === site));
  console.log('✓ Mở lại vẫn còn tab');
  await second.close();
  console.log(`WebCRM ${version} chạy được trên ${process.platform} ${process.arch}`);
} catch (error) {
  failed = true;
  console.error('✗', error);
  shoot('loi');
}
process.exit(failed ? 1 : 0);
