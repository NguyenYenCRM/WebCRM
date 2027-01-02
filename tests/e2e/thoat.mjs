/** Tạm: mở rồi đóng WebCRM nhiều lần, lần nào không thoát thì in mẫu của tiến trình chính. node tests/e2e/thoat.mjs <file chạy> <phút> */
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [binary, minutes] = process.argv.slice(2);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const server = createServer((_q, r) => r.setHeader('content-type', 'text/html; charset=utf-8').end('<title>Trang thử</title><h1>Xin chào</h1>'));
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${server.address().port}/`;
const end = Date.now() + Number(minutes) * 60_000;
const times = []; let hangs = 0;
for (let n = 0; Date.now() < end && hangs < 4; n++) {
  const port = 9400 + n % 500;
  const userData = mkdtempSync(join(tmpdir(), 'thoat-'));
  const child = spawn(binary, [`--remote-debugging-port=${port}`, `--user-data-dir=${userData}`], { stdio: 'ignore' });
  let gone = false; const exit = new Promise((done) => child.once('exit', (...a) => { gone = true; done(a); }));
  const json = async (p) => (await fetch(`http://127.0.0.1:${port}/json/${p}`)).json();
  let page; const from = Date.now();
  while (!page && !gone && Date.now() - from < 120_000) { page = await json('list').then((l) => l.find((p) => p.url.startsWith('webcrm://ui')), () => null); await sleep(200); }
  if (!page) { console.log(`#${n} không mở được`); child.kill('SIGKILL'); continue; }
  const opened = Date.now() - from;
  const wait = [500, 3000, 6000, 10_000][n % 4];
  await sleep(wait / 2);
  const ui = new WebSocket(page.webSocketDebuggerUrl); await new Promise((done) => { ui.onopen = done; });
  ui.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `window.webcrm.navigate(${JSON.stringify(site)})` } }));
  await sleep(wait / 2);
  const control = new WebSocket((await json('version')).webSocketDebuggerUrl); await new Promise((done) => { control.onopen = done; });
  const t = Date.now();
  control.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  const result = await Promise.race([exit, sleep(15_000)]);
  if (result) { times.push(Date.now() - t); console.log(`#${n} mở ${opened} ms, chờ ${wait}, thoát sau ${times.at(-1)} ms, ${result}`); }
  else {
    hangs++;
    console.log(`#${n} TREO, mở ${opened} ms, chờ ${wait}`);
    console.log(execFileSync('ps', ['-axo', 'pid,ppid,stat,etime,command'], { encoding: 'utf8' }).split('\n').filter((l) => /WebCRM|SecurityAgent/.test(l)).map((l) => l.slice(0, 260)).join('\n'));
    console.log(await json('list').then((l) => l.map((p) => p.url), (e) => `cổng điều khiển: ${e.message}`));
    try { execFileSync('sample', [String(child.pid), '2', '-file', '/tmp/mau.txt'], { stdio: 'ignore' }); console.log('BẮT ĐẦU MẪU\n' + readFileSync('/tmp/mau.txt', 'utf8') + '\nHẾT MẪU'); } catch (e) { console.log(e.message); }
    const late = await Promise.race([exit, sleep(30_000)]); console.log(late ? 'sau đó tự thoát' : 'vẫn treo sau 45 giây');
    child.kill('SIGKILL'); await exit;
  }
  ui.close(); control.close();
  rmSync(userData, { recursive: true, force: true, maxRetries: 5 });
}
times.sort((a, b) => a - b);
console.log(`TỔNG ${times.length} lần thoát, ${hangs} lần treo; giữa ${times[times.length >> 1]} ms, lâu nhất ${times.at(-1)} ms`);
process.exit(0);
