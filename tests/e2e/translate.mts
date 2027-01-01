/**
 * Dịch trang trên ứng dụng thật, với bộ dịch thật của Mozilla và website giả. Chạy cùng cách với run.mts.
 * Lần đầu cần mạng để lấy bộ ngôn ngữ Anh-Việt và Pháp-Anh; các file được giữ lại trong WEBCRM_MODELS.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { MODELS_HOME } from '../../electron/main/translate/registry.ts';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
const KEEP = process.env['WEBCRM_MODELS'] ?? join(tmpdir(), 'webcrm-models');
mkdirSync(SHOTS, { recursive: true });
mkdirSync(KEEP, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-dich-'));
const userData = join(work, 'du-lieu');

function model(path: string): Buffer {
  const file = join(KEEP, path.replaceAll('/', '_'));
  if (!existsSync(file)) {
    execFileSync('curl', ['-sSf', '--retry', '3', '-o', `${file}.tai`, MODELS_HOME + path]);
    renameSync(`${file}.tai`, file);
  }
  return readFileSync(file);
}

const head = (lang: string, title: string): string => `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>${title}</title><style>body{font:18px sans-serif;max-width:800px;margin:2em auto}</style>`;
const PAGES: Record<string, string> = {
  '/anh': `${head('en', 'English page')}
    <nav id="menu"><a href="/tiep">Home</a> <a href="/tiep">News</a> <a href="/tiep">Contact us</a></nav>
    <h1>The city opens a new public library</h1>
    <p id="cau">The <a id="lienket" href="/tiep">new library</a> was opened on <b>Monday</b> by the mayor, who thanked the many volunteers.</p>
    <p id="ma">Run <code>npm install</code> before you start the server on your own computer.</p>
    <p id="viet">Đây là một đoạn văn đã được viết sẵn bằng tiếng Việt từ trước.</p>
    <p id="giu" translate="no">Please keep this sentence exactly as it is.</p>
    <pre id="pre">const value = compute the answer;</pre>
    <input id="tim" placeholder="Search the library"><button id="nut">Borrow a book</button><div id="khung"></div>
    <div id="xa" style="margin-top:6000px">The last paragraph is far below the visible part of the page.</div>
    <script>
      lienket.addEventListener('click', (e) => { e.preventDefault(); document.body.dataset.bam = 'roi'; });
      khung.attachShadow({ mode: 'open' }).innerHTML = '<p>This text lives inside a web component.</p>';
    </script>`,
  '/tiep': `${head('en', 'Next page')}<h1>Opening hours</h1><p>The library is open every day from nine in the morning until six in the evening.</p>`,
  // Khai sai ngôn ngữ, như nhiều trang dựng từ mẫu có sẵn.
  '/phap': `${head('en', 'Page française')}<h1>La bibliothèque municipale</h1><p>Le maire a inauguré lundi la nouvelle bibliothèque de la ville en présence de nombreux habitants.</p>`,
  '/xin-dung': `${head('en', 'Leave me')}<meta name="google" content="notranslate"><p>This page asks every browser not to offer a translation, but the reader may still want one.</p>`,
  '/viet': `${head('en', 'Trang Việt')}<h1>Thư viện thành phố</h1><p>Thư viện mới của thành phố đã mở cửa vào thứ Hai với sự có mặt của rất nhiều người dân.</p>`
};
const requests: string[] = [];
let slow = false;
let broken = false;
const server = createServer((req, res) => {
  const url = new URL(req.url!, 'http://a');
  const wanted = url.searchParams.get('model');
  if (wanted === null) return void res.setHeader('content-type', 'text/html; charset=utf-8').end(PAGES[url.pathname] ?? '');
  requests.push(wanted);
  const data = model(wanted);
  if (broken && wanted.includes('model.')) return void res.end(data.subarray(0, 5000));
  res.writeHead(200, { 'content-length': data.length });
  if (slow && wanted.includes('model.')) return void res.write(data.subarray(0, data.length / 2));
  res.end(data);
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const port = (server.address() as AddressInfo).port;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;

let app!: ElectronApplication;
let ui!: Page;
const pageErrors: string[] = [];
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(probe).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const state = () => ui.evaluate(() => window.webcrm.getState());
const translation = async () => (await state()).translation;
const status = (wanted: string) => until(`trạng thái ${wanted}`, async () => { const t = await translation(); return t.status === wanted ? t : null; });
async function start(): Promise<void> {
  app = await _electron.launch({ args: ['.', `--user-data-dir=${userData}`, `--host-resolver-rules=MAP *.vn:80 127.0.0.1:${port}, MAP login.live.com:80 127.0.0.1:${port}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`, '--no-proxy-server'], env, colorScheme: null });
  // Bộ ngôn ngữ thật, nhưng lấy từ máy chủ của bài thử thay cho Internet.
  await app.evaluate(({ session }, { port, home }) => {
    const web = session.fromPartition('webcrm-translate');
    const real = web.fetch.bind(web);
    web.fetch = (url, init) => real(`http://127.0.0.1:${port}/?model=${encodeURIComponent(String(url).slice(home.length))}`, init);
  }, { port, home: MODELS_HOME });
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
async function go(path: string, host = 'thu-vien.vn'): Promise<Page> {
  const url = `http://${host}${path}`;
  await ui.evaluate((u) => window.webcrm.navigate(u), url);
  return until(`trang ${url}`, async () => { const s = await state(); const t = s.tabs.find((x) => x.id === s.activeTabId)!; return t.url === url && !t.loading ? app.windows().find((w) => w.url() === url) : null; });
}
const text = (page: Page, selector: string): Promise<string> => page.evaluate((s) => document.querySelector(s)!.textContent!, selector);
const VIET = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựáàãéèíìóòõúùý]/i;
const translated = (page: Page, selector: string) => until(`${selector} được dịch`, async () => { const t = await text(page, selector); return VIET.test(t) ? t : null; });
const bar = () => ui.getByRole('region', { name: 'Dịch trang' });

let passed = 0;
let failed = 0;
async function test(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    passed++;
    console.log(`✓ ${name}`);
  } catch (error) {
    failed++;
    console.log(`✗ ${name}\n  ${error instanceof Error ? error.message.split('\n').slice(0, 8).join('\n  ') : String(error)}`);
    await shot(`loi-dich-${failed}`).catch(() => undefined);
  }
}

await start();
let page!: Page;
let before = '';

await test('trang tiếng Việt khai sai ngôn ngữ: không hỏi dịch', async () => {
  await go('/viet');
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal((await translation()).status, 'none');
  assert.equal(await bar().count(), 0);
});
await test('trang tiếng Anh: hỏi dịch, chưa tải gì', async () => {
  page = await go('/anh');
  before = await page.evaluate(() => document.body.innerHTML);
  assert.equal((await status('offer')).source, 'en');
  await bar().getByRole('button', { name: 'Dịch sang tiếng Việt' }).waitFor();
  await shot('70-hoi-dich');
  assert.deepEqual(requests, []);
});
await test('bộ ngôn ngữ tải về bị hỏng: báo lỗi, trang còn nguyên', async () => {
  broken = true;
  await bar().getByRole('button', { name: 'Dịch sang tiếng Việt' }).click();
  await status('error');
  await bar().getByRole('alert').waitFor();
  broken = false;
  assert.equal(await page.evaluate(() => document.body.innerHTML), before);
  assert.equal(await ui.evaluate(() => window.webcrm.translation.installed()), 0);
});
await test('đang tải thì hủy được, không để lại file dở', async () => {
  slow = true;
  await bar().getByRole('button', { name: 'Thử lại' }).click();
  await until('tiến độ', async () => (await translation()).progress > 0.2);
  await shot('71-dang-tai');
  await bar().getByRole('button', { name: 'Hủy' }).click();
  await status('offer');
  slow = false;
  await until('dọn file dở', async () => (await ui.evaluate(() => window.webcrm.translation.installed())) === 0);
});
await test('dịch cả trang: câu có liên kết, menu, ô nhập, web component, phần ở xa', async () => {
  await bar().getByRole('button', { name: 'Dịch sang tiếng Việt' }).click();
  await status('done');
  for (const selector of ['h1', '#cau', '#ma', '#menu', '#nut', '#xa']) assert.match(await text(page, selector), VIET, selector);
  assert.match(await page.evaluate(() => document.querySelector('#khung')!.shadowRoot!.textContent!), VIET);
  assert.match(await page.getAttribute('#tim', 'placeholder') ?? '', VIET);
  assert.equal(await text(page, '#menu a'), 'Trang chủ');
  assert.match(await text(page, '#ma'), /npm install [^ ]/);
  assert.match(await text(page, '#lienket'), /thư viện/i);
  assert.match(await text(page, '#cau b'), /hai/i);
  await shot('72-da-dich');
});
await test('giữ nguyên mã lệnh, chữ tiếng Việt sẵn có và phần trang xin không dịch', async () => {
  assert.equal(await text(page, '#ma code'), 'npm install');
  assert.equal(await text(page, '#pre'), 'const value = compute the answer;');
  assert.equal(await text(page, '#giu'), 'Please keep this sentence exactly as it is.');
  assert.equal(await text(page, '#viet'), 'Đây là một đoạn văn đã được viết sẵn bằng tiếng Việt từ trước.');
});
await test('liên kết vẫn là liên kết cũ của trang; website không thấy mã dịch', async () => {
  await page.click('#lienket');
  assert.equal(await page.evaluate(() => document.body.dataset['bam']), 'roi');
  assert.equal(await page.evaluate(() => 'webcrmTranslator' in window), false);
});
await test('chữ mà trang nạp thêm hoặc sửa lại cũng được dịch', async () => {
  await page.evaluate(() => {
    const p = document.createElement('p');
    p.id = 'them';
    p.textContent = 'Three more books have just arrived at the front desk.';
    document.querySelector('#cau')!.after(p);
    document.querySelector('h1')!.firstChild!.nodeValue = 'The library is closed today because of the storm';
  });
  await translated(page, '#them');
  await until('tiêu đề mới', async () => /đóng cửa/i.test(await text(page, 'h1')));
});
await test('Xem bản gốc: trang trở lại như cũ', async () => {
  await page.evaluate(() => {
    document.querySelector('#them')!.remove();
    delete document.body.dataset['bam'];
  });
  await bar().getByRole('button', { name: 'Xem bản gốc' }).click();
  await status('offer');
  assert.equal(await text(page, 'h1'), 'The library is closed today because of the storm');
  await page.evaluate(() => { document.querySelector('h1')!.textContent = 'The city opens a new public library'; });
  assert.equal(await page.evaluate(() => document.body.innerHTML), before);
});
await test('đã dịch thì trang kế tiếp của website đó được dịch tiếp; không tải lại bộ ngôn ngữ', async () => {
  requests.length = 0;
  await bar().getByRole('button', { name: 'Dịch sang tiếng Việt' }).click();
  await translated(page, '#cau');
  page = await go('/tiep');
  await translated(page, 'p');
  await status('done');
  assert.deepEqual(requests, []);
  await bar().getByRole('button', { name: 'Xem bản gốc' }).click();
  await status('offer');
});
await test('tiếng Pháp, khai nhầm là tiếng Anh: nhận ra và dịch qua tiếng Anh', async () => {
  page = await go('/phap');
  assert.equal((await status('offer')).source, 'fr');
  await bar().getByRole('button', { name: 'Dịch sang tiếng Việt' }).click();
  await status('done');
  assert.match(await text(page, 'p'), /thị trưởng|thư viện/i);
});
await test('Luôn dịch tiếng Anh: lần sau tự dịch, kể cả sau khi mở lại ứng dụng', async () => {
  page = await go('/tiep');
  await status('offer');
  await bar().getByRole('button', { name: 'Luôn dịch tiếng Anh' }).click();
  await translated(page, 'p');
  await quit();
  await start();
  page = await go('/anh');
  await translated(page, '#cau');
});
await test('trang đăng nhập: không tự dịch dù đã chọn Luôn dịch, nhưng bấm nút thì vẫn dịch', async () => {
  page = await go('/tiep', 'login.live.com');
  await status('offer');
  assert.equal(await bar().count(), 0);
  assert.match(await text(page, 'p'), /^The library is open/);
  await ui.getByRole('button', { name: 'Dịch trang này' }).click();
  await bar().getByRole('button', { name: 'Dịch sang tiếng Việt' }).click();
  await translated(page, 'p');
});
await test('trang xin đừng tự dịch: không hỏi, không tự dịch, nhưng bấm nút thì vẫn dịch', async () => {
  page = await go('/xin-dung');
  await status('offer');
  assert.equal(await bar().count(), 0);
  await ui.getByRole('button', { name: 'Dịch trang này' }).click();
  await bar().getByRole('button', { name: 'Dịch sang tiếng Việt' }).click();
  await translated(page, 'p');
});
await test('Cài đặt: bỏ ngôn ngữ luôn dịch, tắt hỏi dịch, xóa bộ ngôn ngữ', async () => {
  await ui.evaluate(() => window.webcrm.command('open-settings'));
  await ui.getByText('Bộ ngôn ngữ đã tải').waitFor();
  await ui.getByText('Dịch trang web').scrollIntoViewIfNeeded();
  await shot('73-cai-dat-dich');
  await ui.getByRole('button', { name: 'Bỏ tiếng Anh khỏi mục Luôn dịch' }).click();
  await ui.getByLabel('Khi mở trang tiếng nước ngoài').selectOption('off');
  await ui.getByRole('button', { name: 'Xóa', exact: true }).click();
  await until('xóa xong', async () => (await ui.evaluate(() => window.webcrm.translation.installed())) === 0);
  const s = await state();
  assert.equal(s.prefs['translate.always'], '');
  await go('/tiep');
  await status('offer');
  assert.equal(await bar().count(), 0);
  await ui.getByRole('button', { name: 'Dịch trang này' }).click();
  await bar().waitFor();
});
await test('giao diện không có lỗi', async () => assert.deepEqual(pageErrors, []));

await quit().catch(() => undefined);
server.closeAllConnections();
server.close();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${failed} hỏng`);
process.exit(failed ? 1 : 0);
