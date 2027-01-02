/**
 * Cài bản cũ trên máy thật, rồi xem nó có tự lên bản mới không. GitHub được giả lập ngay trên máy; file cài là file thật.
 * Dùng: node tests/e2e/self-update.mjs <file chạy của bản cũ đã cài> <file cài bản mới> <dong | mo-lai>
 *   dong: người dùng chỉ đóng ứng dụng. mo-lai: người dùng bấm nút cập nhật ngay.
 * Chỉ chạy trên máy thử: dùng đúng thư mục dữ liệu của WebCRM, vì bản mở lại sau khi cài không nhận tham số nào.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const [binaryPath, filePath, mode] = process.argv.slice(2);
if (!process.env.CI) throw new Error('Bài thử này ghi vào dữ liệu WebCRM của máy. Đặt CI=1 nếu đây đúng là máy thử.');
assert.ok(mode === 'dong' || mode === 'mo-lai');
const [binary, file] = [resolve(binaryPath), resolve(filePath)];
const name = basename(file);
const version = /^WebCRM-(\d+\.\d+\.\d+)-/.exec(name)[1];
const { updateRepository } = JSON.parse(readFileSync('package.json', 'utf8'));
const { platform } = process;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, probe, ms = 60_000, every = 500) {
  const end = Date.now() + ms;
  let last;
  for (;;) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) { last = error; }
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}${last ? ` (${last.message})` : ''}`);
    await sleep(every);
  }
}
const listen = async (server) => { await new Promise((done) => server.listen(0, '127.0.0.1', done)); return server.address().port; };

const site = `http://127.0.0.1:${await listen(createServer((_req, res) => res.setHeader('content-type', 'text/html; charset=utf-8').end('<title>Trang đang xem</title>')))}/`;
const work = mkdtempSync(join(tmpdir(), 'webcrm-github-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=github.com', '-keyout', join(work, 'khoa.pem'), '-out', join(work, 'chung-chi.pem')], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const hash = createHash('sha256');
for await (const part of createReadStream(file)) hash.update(part);
const { size } = statSync(file);
const release = JSON.stringify({
  tag_name: `v${version}`, body: 'Bản thử',
  assets: [{ name, size, digest: `sha256:${hash.digest('hex')}`, browser_download_url: `https://github.com/${updateRepository}/releases/download/v${version}/${name}` }]
});
const github = await listen(createSecureServer({ key: readFileSync(join(work, 'khoa.pem')), cert: readFileSync(join(work, 'chung-chi.pem')) }, (req, res) => {
  if (req.headers.host === 'api.github.com') return req.url.endsWith('/releases/latest') ? res.end(release) : res.writeHead(404).end();
  if (!req.url.endsWith(`/${name}`)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-length': size });
  createReadStream(file).pipe(res);
}));

const PORT = 9341;
const json = async (path) => (await fetch(`http://127.0.0.1:${PORT}/json/${path}`)).json();
/** Chạy một biểu thức trong giao diện của ứng dụng đang mở. */
async function evaluate(expression) {
  const page = (await json('list')).find((p) => p.url.startsWith('webcrm://ui'));
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  const answer = await new Promise((done, fail) => {
    socket.onmessage = ({ data }) => done(JSON.parse(data));
    socket.onclose = () => fail(new Error('Ứng dụng đã đóng'));
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  socket.close();
  if (answer.error || answer.result.exceptionDetails) throw new Error(JSON.stringify(answer.error ?? answer.result.exceptionDetails));
  return answer.result.result.value;
}
const state = () => evaluate('window.webcrm.getState()');
const running = async () => /WebCRM\/([\d.]+)/.exec((await json('version'))['User-Agent'])[1];
/** Dùng Chuỗi khóa thật của Mac: nếu bản cũ không trao được khóa thì macOS hỏi mật khẩu, không ai trả lời và bài thử hỏng ở bước đọc lại mật khẩu. */
const launch = () => spawn(binary, [
  `--remote-debugging-port=${PORT}`, '--no-proxy-server', '--ignore-certificate-errors', `--host-resolver-rules=MAP api.github.com:443 127.0.0.1:${github},MAP github.com:443 127.0.0.1:${github}`
], { stdio: ['ignore', 'inherit', 'inherit'] });
const exited = (child) => child.exitCode !== null || child.signalCode !== null;
async function close() {
  const control = new WebSocket((await json('version')).webSocketDebuggerUrl);
  await new Promise((done, fail) => { control.onopen = done; control.onerror = fail; });
  control.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
}
const output = (command, args) => { try { return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
const powershell = (command) => output('powershell', ['-NoProfile', '-Command', command]).trim();
const installed = () => {
  if (platform === 'win32') return powershell(`(Get-Item '${binary}').VersionInfo.ProductVersion`).replace(/^(\d+\.\d+\.\d+).*/s, '$1');
  if (platform === 'darwin') return output('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', resolve(binary, '../../Info.plist')]).trim();
  return output('dpkg-query', ['-W', '-f=${Version}', 'webcrm']).trim();
};
/** Bản nào đang được macOS cho đọc khóa mà không hỏi. */
const keyOwners = () => /0x00000007 <blob>="WebCRM Safe Storage"\n[\s\S]*?(?=\nkeychain: |$)/.exec(output('security', ['dump-keychain', '-a']))?.[0].match(/cdhash:[0-9a-f]+/g) ?? [];
const signatureOf = () => `cdhash:${/^CDHash=(\w+)$/m.exec(execFileSync('/bin/sh', ['-c', 'codesign -dvvv "$1" 2>&1', 'sh', resolve(binary, '../../..')], { encoding: 'utf8' }))[1]}`;
const mainProcesses = () => (platform === 'win32'
  ? powershell(`Get-CimInstance Win32_Process -Filter "Name='WebCRM.exe'" | ? { $_.CommandLine -notmatch '--type=' } | % ProcessId`)
  : output('pgrep', ['-f', `^${binary}`])).split(/\s+/).filter(Boolean);

let failed = false;
try {
  const before = installed();
  assert.notEqual(before, version, 'Hai bản phải khác số');
  const old = launch();
  await until('bản cũ mở xong', async () => (await state())?.tabs.length, 120_000);
  assert.equal(await running(), before);
  // Người chọn mở tab mới khi khởi động vẫn phải thấy lại trang đang xem. Chỉ xem được trên Ubuntu, nơi bản tự mở lại giữ cổng điều khiển.
  if (platform === 'linux' && mode === 'mo-lai') await evaluate(`window.webcrm.settings.set('general.startup', 'newtab')`);
  await evaluate(`window.webcrm.navigate(${JSON.stringify(site)})`);
  await until('trang đang xem', async () => (await state()).tabs.some((tab) => tab.title === 'Trang đang xem'));
  if (platform === 'darwin') {
    await evaluate(`window.webcrm.passwords.save(${JSON.stringify({ address: 'example.com', username: 'yen', password: '123456' })})`);
    assert.deepEqual(keyOwners(), [signatureOf()], 'khóa phải thuộc về bản cũ');
  }
  const { update } = await until('tự tìm, tự tải bản mới', async () => { const s = await state(); return s.update.status === 'ready' && s; }, 120_000);
  assert.equal(update.way, platform === 'linux' ? 'password' : 'self');
  assert.ok((await state()).notices.some((n) => n.update === 'open'), 'thiếu thông báo');
  console.log(`✓ Bản ${before} tự tìm và tải bản ${update.version} trong lúc đang dùng`);
  await sleep(3000);
  assert.ok(!exited(old), 'ứng dụng tự đóng khi đang dùng');
  assert.equal(installed(), before);

  if (mode === 'dong') {
    await close();
    await until('bản cũ thoát', () => exited(old), 30_000);
    await until('bản mới vào đúng chỗ', () => installed() === version, 120_000, 1000);
    if (platform === 'win32') await until('bộ cài chạy xong', () => powershell(`(Get-Process | ? Name -like 'WebCRM-*-Setup').Count`) === '0');
    // Trên Mac, bản mới chạy ngầm một lát để nhận khóa rồi tự thoát.
    if (platform === 'darwin') {
      const from = Date.now();
      await until('bản mới nhận khóa xong', () => keyOwners().includes(signatureOf()), 30_000);
      await until('phần nhận khóa thoát', () => mainProcesses().length === 0, 10_000);
      console.log(`Nhận khóa xong sau ${((Date.now() - from) / 1000).toFixed(1)} giây`);
    }
    await sleep(3000);
    assert.deepEqual(mainProcesses(), [], 'chỉ đóng thì không được tự mở lại');
    console.log('✓ Đóng ứng dụng là bản mới được cài, không tự mở lại');
    await evaluate('1').then(() => assert.fail('còn chạy'), () => undefined);
  } else {
    await evaluate(`void window.webcrm.updates.open()`).catch(() => undefined);
    await until('bản cũ thoát', () => exited(old));
    await until('bản mới vào đúng chỗ', () => installed() === version, 120_000, 1000);
    await until('tự mở lại', () => mainProcesses().length > 0, 60_000, 1000);
    console.log('✓ Bấm cập nhật: ứng dụng cài bản mới rồi tự mở lại');
    await sleep(8000);
    if (platform !== 'linux') {
      // Bản tự mở lại không có cổng điều khiển: đóng nó như người dùng rồi mở lại để xem bên trong.
      if (platform === 'win32') powershell(`Get-Process WebCRM | ? MainWindowHandle -ne 0 | % { $_.CloseMainWindow() }`);
      else for (const pid of mainProcesses()) process.kill(Number(pid), 'SIGTERM');
      await until('bản mới thoát', () => mainProcesses().length === 0, 40_000, 1000);
      await sleep(1000);
    }
  }
  if (mode === 'dong' || platform !== 'linux') launch();
  await until('bản mới mở xong', async () => (await state())?.tabs.length, 120_000);
  assert.equal(await running(), version);
  const visited = await evaluate(`window.webcrm.history.list({ text: '', limit: 50 })`);
  assert.ok(visited.some((item) => item.url === site), 'mất lịch sử');
  if (platform === 'darwin') {
    // Chỉ khi giải mã đúng thì WebCRM mới biết đây là mật khẩu yếu.
    const report = await Promise.race([evaluate('window.webcrm.passwords.check()'), sleep(20_000).then(() => 'macOS đang hỏi mật khẩu')]);
    assert.equal(report.weak?.length, 1, JSON.stringify(report));
    assert.deepEqual(report.unreadable, []);
    assert.deepEqual(keyOwners(), [signatureOf()], 'khóa phải thuộc về bản mới');
    assert.ok(!output('security', ['dump-keychain']).includes('dang chuyen'), 'còn sót bản dự phòng của khóa');
    console.log('✓ macOS không hỏi mật khẩu Chuỗi khóa, mật khẩu đã lưu vẫn đọc được');
  }
  const now = await until('tab đang xem được mở lại', async () => { const s = await state(); return s.tabs.some((tab) => tab.url === site) && s; });
  // Bản tự mở lại trên Windows và Mac đã hiện thông báo này trước khi bài thử đóng nó.
  if (mode === 'dong' || platform === 'linux') assert.ok(now.notices.some((n) => n.text.includes(`lên bản ${version}`)), 'không báo đã cập nhật');
  console.log(`✓ Đang chạy bản ${version}, dữ liệu còn nguyên`);
  await close();
  await sleep(2000);
} catch (error) {
  failed = true;
  console.error('✗', error, '\nĐang cài:', installed(), '\nĐang chạy:', mainProcesses());
  try { console.error(JSON.stringify((await state()).update)); } catch { /* đã đóng */ }
}
process.exit(failed ? 1 : 0);
