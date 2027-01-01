/** Chặn quảng cáo có sẵn trên ứng dụng thật, với bộ lọc và website giả. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { makeFilters } from '../fixtures/adblock.ts';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-qc-'));
const userData = join(work, 'du-lieu');
mkdirSync(userData);
const legacy = process.env['WEBCRM_LEGACY'] === '1';
writeFileSync(join(userData, 'adblock.json.gz'), makeFilters([
  '||mang-qc.vn^', '/bieu-ngu/*$image', '@@||mang-qc.vn/can.js', '||bat-ra.vn^$popup', '##.qc-chung', 'bao.vn##.qc-rieng', '@@||giu.vn^$generichide'
]));

const requests: string[] = [];
const dnt = new Map<string, unknown>();
const agents = new Map<string, string>();
const answer: RequestListener = (req, res) => {
  res.setHeader('cache-control', 'no-store');
  const { host } = req.headers;
  // Cột tin ở tab mới hỏi danh sách video của các kênh, không phải yêu cầu của trang đang thử.
  if (req.url!.startsWith('/feeds/')) return void res.writeHead(404).end();
  requests.push(`${host}${req.url}`);
  dnt.set(`${host}${req.url}`, req.headers['dnt']);
  agents.set(`${host}${req.url}`, req.headers['user-agent'] ?? '');
  if (req.url!.endsWith('.js')) return void res.writeHead(200, { 'content-type': 'text/javascript' }).end('');
  if (req.url!.endsWith('.png')) return void res.writeHead(404).end();
  if (req.url === '/phat.json') return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"adPlacements":[1],"playerResponse":{"adSlots":[1],"video":2}}');
  const video = host === 'www.youtube.com' ? `<script>var ytInitialPlayerResponse = {"adPlacements":[1],"adSlots":[2],"video":1};
    document.body.dataset.dau = JSON.stringify(ytInitialPlayerResponse);
    fetch('/phat.json').then((r) => r.json()).then((d) => { document.body.dataset.sau = JSON.stringify(d) + JSON.stringify(JSON.parse('{"adSlots":[3],"x":1}')); });</script>` : '';
  res.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><title>Trang ${host}</title><h1>${host}</h1>
    <div class="qc-chung">chung</div><div class="qc-rieng">riêng</div>
    <script src="http://cdn.mang-qc.vn/1.js"></script><script src="http://mang-qc.vn/can.js"></script><script src="/thuong.js"></script><img src="/bieu-ngu/1.png">
    <button id="bat" onclick="window.open('http://bat-ra.vn/')">Xem</button> <a id="moi" target="_blank" href="http://tot.vn/">Mở</a>${video}
    <script>document.body.dataset.hien = [...document.querySelectorAll('div')].filter((d) => getComputedStyle(d).display !== 'none').map((d) => d.textContent).join()</script>`);
};
const server = createServer(answer);
// Chromium luôn mở youtube.com bằng https.
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=www.youtube.com', '-keyout', join(work, 'khoa.pem'), '-out', join(work, 'chung-chi.pem')], { stdio: 'ignore' });
const secure = createSecureServer({ key: readFileSync(join(work, 'khoa.pem')), cert: readFileSync(join(work, 'chung-chi.pem')) }, answer);
await new Promise<void>((done) => secure.listen(0, '127.0.0.1', done));
const securePort = (secure.address() as AddressInfo).port;
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const port = (server.address() as AddressInfo).port;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;

let app!: ElectronApplication;
let ui!: Page;
const pageErrors: string[] = [];
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(probe).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const state = () => ui.evaluate(() => window.webcrm.getState());
const active = async () => { const s = await state(); return s.tabs.find((t) => t.id === s.activeTabId)!; };
async function start(): Promise<void> {
  app = await _electron.launch({ args: ['.', `--user-data-dir=${userData}`, `--host-resolver-rules=MAP *.vn:80 127.0.0.1:${port}, MAP *.youtube.com:443 127.0.0.1:${securePort}, MAP *.google.com:443 127.0.0.1:${securePort}, MAP * ~NOTFOUND`, '--no-proxy-server', '--ignore-certificate-errors'], env, colorScheme: null });
  if (process.env['WEBCRM_LOG']) app.process().stderr!.on('data', (d: Buffer) => console.log(String(d)));
  ui = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
  ui.setDefaultTimeout(20_000);
  ui.on('pageerror', (e) => pageErrors.push(e.message));
  await until('sẵn sàng', async () => (await state()).tabs.length > 0);
}
async function quit(): Promise<void> {
  const exited = new Promise((done) => app.process().once('exit', done));
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
  await exited;
}
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 400));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
const go = (url: string) => ui.evaluate((u) => window.webcrm.navigate(u), url);
const opened = (url: string) => until(`trang ${url}`, async () => { const t = await active(); return t.url === url && !t.loading && !t.error && t.title.startsWith('Trang') ? app.windows().find((w) => w.url() === url) : null; });
const visit = async (url: string) => { requests.length = 0; await go(url); const page = await opened(url); await page.waitForLoadState(); return page; };
/** Các phần còn hiện trên trang và các yêu cầu đã tới máy chủ. */
const look = async (page: Page) => ({ shown: await page.evaluate(() => [...document.querySelectorAll('div')].filter((d) => getComputedStyle(d).display !== 'none').map((d) => d.textContent)), sent: requests.map((r) => r.replace(/^[^/]*/, '')) });
const CLEAN = ['/', '/can.js', '/thuong.js'];
const DIRTY = ['/', '/1.js', '/bieu-ngu/1.png', '/can.js', '/thuong.js'];
const sorted = (list: string[]) => [...new Set(list)].filter((r) => r !== '/favicon.ico').sort();

let passed = 0;
let failed = 0;
async function test(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    passed++;
    console.log(`✓ ${name}`);
  } catch (error) {
    failed++;
    console.log(`✗ ${name}\n  ${error instanceof Error ? error.message.split('\n').slice(0, 6).join('\n  ') : String(error)}`);
    await shot(`loi-qc-${failed}`).catch(() => undefined);
  }
}


await start();

await test('bật sẵn: chặn yêu cầu và ẩn phần quảng cáo trước khi trang vẽ', async () => {
  const page = await visit('http://bao.vn/');
  const { shown, sent } = await look(page);
  assert.deepEqual(sorted(sent), CLEAN);
  assert.deepEqual(shown, []);
  assert.equal(await page.evaluate(() => document.body.dataset['hien']), '');
  assert.equal(await page.evaluate(() => typeof (window as unknown as { chrome?: { declarativeNetRequest?: unknown } }).chrome?.declarativeNetRequest), 'undefined');
});
await test('phần tử riêng của trang khác và trang được miễn phần tử chung vẫn hiện', async () => {
  assert.deepEqual((await look(await visit('http://tot.vn/'))).shown, ['riêng']);
  assert.deepEqual((await look(await visit('http://giu.vn/'))).shown, ['chung', 'riêng']);
});
await test('nút hình khiên: đếm, tắt cho một trang, bật lại', async () => {
  await visit('http://bao.vn/');
  await ui.getByRole('button', { name: 'Đang chặn quảng cáo' }).click();
  if (legacy) await ui.getByText('Đang bật cho trang này.').waitFor();
  else await ui.getByText('Đã chặn 2 yêu cầu quảng cáo').waitFor();
  await shot('70-chan-quang-cao');
  requests.length = 0;
  await ui.getByRole('switch').click();
  await ui.getByRole('button', { name: 'Không chặn quảng cáo trên trang này' }).waitFor();
  await until('tải lại', () => requests.includes('bao.vn/thuong.js') && requests.includes('bao.vn/bieu-ngu/1.png'));
  const { shown, sent } = await look(await opened('http://bao.vn/'));
  assert.deepEqual(sorted(sent), DIRTY);
  assert.deepEqual(shown, ['chung', 'riêng']);
  assert.deepEqual(sorted((await look(await visit('http://tot.vn/'))).sent), CLEAN);
  await visit('http://bao.vn/');
  await ui.evaluate(() => window.webcrm.adblock.setSite(true));
  await until('chặn lại', async () => (await look(await opened('http://bao.vn/'))).shown.length === 0);
  assert.deepEqual(sorted((await look(await visit('http://bao.vn/'))).sent), CLEAN);
});
await test('cửa sổ quảng cáo bật ra khi bấm không mở, liên kết thường vẫn mở', async () => {
  const page = await visit('http://tot.vn/');
  await page.click('#bat');
  await new Promise((r) => setTimeout(r, 400));
  assert.equal((await state()).tabs.length, 1);
  await page.click('#moi');
  await until('tab mới', async () => (await state()).tabs.length === 2);
  await ui.evaluate(async () => window.webcrm.tabCommand('close', (await window.webcrm.getState()).activeTabId!));
  await until('đóng', async () => (await state()).tabs.length === 1);
});
await test('dữ liệu của trình phát YouTube không còn quảng cáo', async () => {
  const page = await visit('https://www.youtube.com/');
  const sau = await until('dữ liệu sau', () => page.evaluate(() => document.body.dataset['sau']));
  assert.equal(await page.evaluate(() => document.body.dataset['dau']), '{"video":1}');
  assert.equal(sau, '{"playerResponse":{"video":2}}{"x":1}');
});
await test('xóa cookie và dữ liệu website không làm tắt phần chặn', async () => {
  await ui.evaluate(() => window.webcrm.privacy.clear(['cookies', 'cache'], 'all'));
  const { shown, sent } = await look(await visit('http://bao.vn/'));
  assert.deepEqual([sorted(sent), shown], [CLEAN, []]);
});
/** Chỉ trang đăng nhập Google thấy tên WebCRM, ở cả máy chủ lẫn mã của trang; nơi khác thấy Chromium như trước. */
const checkNames = async (): Promise<void> => {
  for (const [url, named] of [['https://accounts.google.com/', true], ['https://www.google.com/', false], ['http://bao.vn/', false]] as const) {
    const page = await visit(url);
    const seen = [agents.get(new URL(url).host + '/')!, await page.evaluate(() => navigator.userAgent)];
    for (const agent of seen) assert.match(agent, named ? / Chrome\/\S+ Safari\/\S+ WebCRM\/[\d.]+$/ : / Chrome\/\S+ Safari\/[\d.]+$/, url);
    assert.equal(seen[0], seen[1], url);
  }
  assert.match(agents.get('accounts.google.com/thuong.js')!, / WebCRM\//);
};
await test('xưng tên WebCRM ở trang đăng nhập Google, không đổi gì ở website khác', checkNames);
/** Passkey không mở được trên Mac và Linux: trang phải được trả lời ngay thay vì chờ mãi. Trên Windows máy tự lo. */
const checkPasskeys = async (): Promise<void> => {
  if (process.platform === 'win32') return;
  const ask = (transports: string) => {
    const publicKey: PublicKeyCredentialRequestOptions = { challenge: new Uint8Array(32), timeout: 60_000, userVerification: 'preferred' };
    if (transports) publicKey.allowCredentials = [{ type: 'public-key', id: new Uint8Array(16), transports: transports.split(' ') as AuthenticatorTransport[] }];
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 1500);
    return navigator.credentials.get({ publicKey, signal: stop.signal }).then(() => 'được', (e: Error) => e.name);
  };
  const google = await visit('https://accounts.google.com/');
  assert.deepEqual([await google.evaluate(() => 'PublicKeyCredential' in window), await google.evaluate(ask, ''), await google.evaluate(ask, 'usb')], [false, 'NotAllowedError', 'NotAllowedError']);
  const other = await visit('https://www.youtube.com/');
  // AbortError: Chromium đang chờ người dùng chạm vào khóa USB, tới khi trang hủy.
  assert.deepEqual([await other.evaluate(ask, ''), await other.evaluate(ask, 'internal hybrid'), await other.evaluate(ask, 'usb')], ['NotAllowedError', 'NotAllowedError', 'AbortError']);
  assert.equal(await other.evaluate(() => navigator.credentials.create({ publicKey: {
    challenge: new Uint8Array(32), rp: { name: 'a' }, user: { id: new Uint8Array(8), name: 'a', displayName: 'a' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], authenticatorSelection: { residentKey: 'required' }
  } }).then(() => 'được', (e: Error) => e.name)), 'NotAllowedError');
  assert.equal(await other.evaluate(() => PublicKeyCredential.isConditionalMediationAvailable()), false);
};
await test('passkey: trang được trả lời ngay là không có, khóa USB vẫn được hỏi', checkPasskeys);
await test('passkey trong khung nhúng của trang cũng được trả lời ngay', async () => {
  if (process.platform === 'win32') return;
  const page = await visit('https://www.youtube.com/');
  await page.evaluate(() => { const f = document.createElement('iframe'); f.allow = 'publickey-credentials-get *'; f.src = 'https://www.google.com/'; document.body.append(f); });
  const frame = await until('khung', () => page.frames().find((f) => f.url() === 'https://www.google.com/'));
  await frame.waitForLoadState();
  assert.equal(await frame.evaluate(() => { const stop = new AbortController(); setTimeout(() => stop.abort(), 1500); return navigator.credentials.get({ publicKey: { challenge: new Uint8Array(32) }, signal: stop.signal }).catch((e: Error) => e.name); }), 'NotAllowedError');
});
await test('tắt chặn quảng cáo rồi vẫn xưng tên', async () => {
  await ui.evaluate(() => window.webcrm.settings.set('ads.block', false));
  await until('tắt', async () => (await look(await visit('http://bao.vn/'))).shown.length === 2);
  await checkNames();
  await ui.evaluate(() => window.webcrm.settings.set('ads.block', true));
  await until('bật', async () => (await look(await visit('http://bao.vn/'))).shown.length === 0);
});
await test('Cài đặt: tắt hẳn, vẫn gửi được tín hiệu không theo dõi, rồi bật lại', async () => {
  await ui.evaluate(() => window.webcrm.command('open-settings'));
  await ui.getByRole('button', { name: 'Chặn quảng cáo', exact: true }).click();
  await ui.getByText(/Bộ lọc ngày/).waitFor();
  await shot('71-cai-dat-chan-quang-cao');
  await ui.getByRole('switch', { name: 'Chặn quảng cáo' }).click();
  // Chỉ để lại một tab, vì các bước sau tìm trang theo địa chỉ.
  await ui.evaluate(async () => window.webcrm.tabCommand('close', (await window.webcrm.getState()).activeTabId!));
  await until('đóng', async () => (await state()).tabs.length === 1);
  await ui.evaluate(() => window.webcrm.settings.set('privacy.doNotTrack', true));
  const { shown, sent } = await look(await until('tắt', async () => { const p = await visit('http://bao.vn/'); return (await look(p)).shown.length === 2 && dnt.get('bao.vn/') === '1' ? p : null; }));
  assert.deepEqual([sorted(sent), shown], [DIRTY, ['chung', 'riêng']]);
  assert.equal(await ui.getByRole('button', { name: /chặn quảng cáo/i }).count(), 0);
  await ui.evaluate(() => window.webcrm.settings.set('ads.block', true));
  await until('bật', async () => (await look(await visit('http://bao.vn/'))).shown.length === 0);
  assert.deepEqual([sorted(requests.map((r) => r.replace(/^[^/]*/, ''))), dnt.get('bao.vn/')], [CLEAN, '1']);
});
await test('cửa sổ riêng tư cũng chặn, đếm và gửi tín hiệu', async () => {
  const normal = ui;
  await ui.evaluate(() => window.webcrm.command('new-private-window'));
  ui = await until('giao diện riêng tư', () => app.windows().find((w) => w.url().startsWith('webcrm://ui') && w !== normal));
  ui.setDefaultTimeout(20_000);
  await until('sẵn sàng', async () => (await state()).isPrivate);
  dnt.clear();
  const page = await visit('http://tot.vn/');
  const { shown, sent } = await look(page);
  assert.deepEqual([sorted(sent), shown, dnt.get('tot.vn/')], [CLEAN, ['riêng'], '1']);
  assert.equal(await ui.evaluate(() => window.webcrm.adblock.count()), 2);
  const tube = await visit('https://www.youtube.com/');
  await until('dữ liệu sau', () => tube.evaluate(() => document.body.dataset['sau'] === '{"playerResponse":{"video":2}}{"x":1}'));
  assert.equal(await tube.evaluate(() => document.body.dataset['dau']), '{"video":1}');
  await visit('http://tot.vn/');
  await ui.evaluate(() => window.webcrm.adblock.setSite(false));
  await until('tắt', async () => (await look(await opened('http://tot.vn/'))).shown.length === 2);
  await ui.evaluate(() => window.webcrm.adblock.setSite(true));
  await until('bật', async () => (await look(await opened('http://tot.vn/'))).shown.length === 1);
  await checkNames();
  await checkPasskeys();
  await ui.evaluate(() => window.webcrm.command('close-window')).catch(() => undefined);
  ui = normal;
});
await test('mở lại ứng dụng: trang được khôi phục đã chặn ngay', async () => {
  await visit('http://bao.vn/');
  await quit();
  requests.length = 0;
  await start();
  const page = await opened('http://bao.vn/');
  await page.waitForLoadState();
  const { shown, sent } = await look(page);
  assert.deepEqual([sorted(sent), shown], [CLEAN, []]);
});
await test('giao diện không có lỗi', async () => assert.deepEqual(pageErrors, []));

await quit();
server.close();
secure.close();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${failed} hỏng`);
process.exit(failed ? 1 : 0);
