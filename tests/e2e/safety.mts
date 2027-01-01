/** Chặn trang nguy hiểm, người lớn và cờ bạc trên ứng dụng thật, với danh sách và website giả. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { makeBlocklist } from '../fixtures/blocklist.ts';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-chan-'));
const userData = join(work, 'du-lieu');
mkdirSync(userData);
const NAMES = { danger: ['lua-dao.vn'], adult: ['nguoi-lon.vn'], gambling: ['co-bac.vn'] };
writeFileSync(join(userData, 'blocklist.bin'), makeBlocklist(NAMES));

const requests: string[] = [];
const server = createServer((req, res) => {
  const { host } = req.headers;
  requests.push(`${host}${req.url}`);
  if (req.url === '/chuyen') return void res.writeHead(302, { location: 'http://nguoi-lon.vn/' }).end();
  if (req.url === '/virus.zip') return void res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment' }).end('PK');
  res.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><title>Trang ${host}</title><h1>${host}</h1>
    <a id="xau" href="http://lua-dao.vn/vao">Nhận quà</a> <a id="moi" target="_blank" href="http://co-bac.vn/">Chơi</a> <a id="chuyen" href="/chuyen">Chuyển</a>
    <button id="ve" onclick="history.back()">Về</button>${req.url === '/khung' ? '<iframe src="http://co-bac.vn/quang-cao"></iframe>' : ''}`);
});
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
  app = await _electron.launch({ args: ['.', `--user-data-dir=${userData}`, `--host-resolver-rules=MAP *.vn:80 127.0.0.1:${port}, MAP * ~NOTFOUND`, '--no-proxy-server'], env, colorScheme: null });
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
const blocked = (category: string, site: string) => until(`chặn ${site}`, async () => { const t = await active(); return t.error?.category === category && t.url.includes(site) ? t : null; });
/** Trang bị che ngay sau khi bấm nên lệnh click không bao giờ báo xong. */
const press = (page: Page, link: string): void => void page.click(link, { timeout: 3000 }).catch(() => undefined);
const sent = (site: string) => requests.filter((r) => r.startsWith(site));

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
    await shot(`loi-chan-${failed}`).catch(() => undefined);
  }
}

await start();

await test('gõ địa chỉ trang người lớn, cờ bạc: bị chặn, không gửi yêu cầu nào', async () => {
  for (const [site, category] of [['nguoi-lon.vn', 'adult'], ['www.co-bac.vn', 'gambling'], ['xemporn.vn', 'adult']] as const) {
    await go(`http://${site}/`);
    await blocked(category, site);
  }
  await ui.getByRole('heading', { name: 'Trang này đã bị chặn' }).waitFor();
  // Chặn thẳng: không có lối mở trang hay nút báo nhầm.
  assert.deepEqual(await ui.getByRole('alert').getByRole('button').allTextContents().then((t) => t.map((x) => x.trim())), ['Quay lại']);
  await shot('50-chan-nguoi-lon');
  assert.deepEqual(requests, []);
});
await test('tìm biểu tượng cho dấu trang: hỏi trang tốt, không gọi tới trang bị chặn', async () => {
  const ids = await ui.evaluate(async () => {
    const { bookmarks } = window.webcrm;
    const [bar] = await bookmarks.tree();
    for (const site of ['lua-dao.vn', 'co-bac.vn', 'hinh.vn']) await bookmarks.addPage({ url: `http://${site}/`, title: site }, bar!.id);
    return (await bookmarks.tree())[0]!.children.map((c) => c.id);
  });
  await until('hỏi trang tốt', () => sent('hinh.vn/favicon.ico').length > 0);
  assert.deepEqual([...sent('lua-dao.vn'), ...sent('co-bac.vn')], []);
  for (const id of ids) await ui.evaluate((i) => window.webcrm.bookmarks.remove({ type: 'bookmark', id: i }), id);
});
await test('bấm liên kết tới trang lừa đảo: cảnh báo, Quay lại về đúng trang đang xem', async () => {
  await go('http://tot.vn/');
  const page = await opened('http://tot.vn/');
  await page.evaluate(() => { document.body.dataset['dau'] = 'còn'; });
  press(page, '#xau');
  await blocked('danger', 'lua-dao.vn');
  await ui.getByRole('heading', { name: 'Trang này có thể nguy hiểm' }).waitFor();
  await shot('51-canh-bao-nguy-hiem');
  await ui.getByRole('alert').getByRole('button', { name: 'Quay lại' }).click();
  await opened('http://tot.vn/');
  assert.equal(await page.evaluate(() => document.body.dataset['dau']), 'còn');
  assert.deepEqual(sent('lua-dao.vn'), []);
});
await test('trang tốt tự chuyển sang trang xấu, và liên kết mở tab mới', async () => {
  const page = await opened('http://tot.vn/');
  await page.evaluate(() => document.querySelector<HTMLElement>('#chuyen')!.click());
  await until('yêu cầu', () => sent('tot.vn/chuyen').length > 0);
  await blocked('adult', 'nguoi-lon.vn');
  await ui.evaluate(() => window.webcrm.command('back'));
  await opened('http://tot.vn/');
  press(page, '#moi');
  await blocked('gambling', 'co-bac.vn');
  assert.equal((await state()).tabs.length, 2);
  await ui.getByRole('alert').getByRole('button', { name: 'Quay lại' }).click();
  await until('tab mới', async () => (await active()).page === 'newtab');
  await ui.evaluate(async () => window.webcrm.tabCommand('close', (await window.webcrm.getState()).activeTabId!));
  await opened('http://tot.vn/');
  assert.deepEqual([...sent('nguoi-lon.vn'), ...sent('co-bac.vn')], []);
});
await test('khung quảng cáo cờ bạc trong trang tốt để trống, trang tốt vẫn hiện', async () => {
  await go('http://tot.vn/khung');
  await opened('http://tot.vn/khung');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await active()).error, null);
  assert.deepEqual(sent('co-bac.vn'), []);
});
await test('file từ trang nguy hiểm không được tải', async () => {
  await app.evaluate(({ session }) => session.fromPartition('persist:profile-default').downloadURL('http://lua-dao.vn/virus.zip'));
  await until('thông báo', async () => (await state()).notices.some((n) => n.text.includes('Đã chặn một file')));
  assert.deepEqual(await ui.evaluate(() => window.webcrm.downloads.list('').then((d) => d.items)), []);
});
await test('vẫn mở trang nguy hiểm sau khi được cảnh báo', async () => {
  await go('http://lua-dao.vn/');
  await blocked('danger', 'lua-dao.vn');
  await ui.getByRole('button', { name: /vẫn mở/ }).click();
  await opened('http://lua-dao.vn/');
  await go('http://tot.vn/');
  await opened('http://tot.vn/');
  await ui.evaluate(() => window.webcrm.command('back'));
  await opened('http://lua-dao.vn/');
});
await test('lệnh vẫn mở không có tác dụng với trang người lớn', async () => {
  await go('http://nguoi-lon.vn/');
  await blocked('adult', 'nguoi-lon.vn');
  await ui.evaluate(() => window.webcrm.command('open-anyway'));
  await new Promise((r) => setTimeout(r, 200));
  await blocked('adult', 'nguoi-lon.vn');
  assert.deepEqual(sent('nguoi-lon.vn'), []);
});
await test('Cài đặt: cho phép một trang bị chặn nhầm, tắt rồi bật lại từng loại', async () => {
  await ui.evaluate(() => window.webcrm.command('open-settings'));
  await ui.getByRole('navigation', { name: 'Nhóm cài đặt' }).getByRole('button', { name: 'Chặn trang xấu' }).click();
  await ui.getByRole('heading', { name: 'Chặn trang xấu' }).waitFor();
  const input = ui.getByLabel('Tên trang luôn được mở');
  await input.fill('khong');
  await input.press('Enter');
  await ui.getByText('Hãy nhập tên trang').waitFor();
  await input.fill('https://www.nguoi-lon.vn/abc');
  await input.press('Enter');
  await ui.getByRole('button', { name: 'Bỏ nguoi-lon.vn' }).waitFor();
  await shot('52-cai-dat-chan');
  await go('http://nguoi-lon.vn/');
  await opened('http://nguoi-lon.vn/');
  await ui.evaluate(() => window.webcrm.settings.set('safety.allowed', ''));
  await ui.evaluate(() => window.webcrm.command('reload'));
  await blocked('adult', 'nguoi-lon.vn');
  await ui.evaluate(() => window.webcrm.settings.set('safety.gambling', false));
  await go('http://co-bac.vn/');
  await opened('http://co-bac.vn/');
  await ui.evaluate(() => window.webcrm.settings.set('safety.gambling', true));
  // Lùi rồi tiến vào trang giờ đã bị chặn.
  await go('http://tot.vn/');
  await opened('http://tot.vn/');
  await ui.evaluate(() => window.webcrm.command('back'));
  await blocked('gambling', 'co-bac.vn');
  await ui.evaluate(() => window.webcrm.command('back'));
  const page = await opened('http://tot.vn/');
  press(page, '#ve');
  await blocked('gambling', 'co-bac.vn');
});
await test('trang bị chặn không nằm trong lịch sử, cửa sổ riêng tư cũng chặn', async () => {
  const urls = await ui.evaluate(async () => JSON.stringify(await window.webcrm.history.list({ text: '', limit: 100 })));
  assert.doesNotMatch(urls, /xemporn/);
  await ui.evaluate(() => window.webcrm.command('new-private-window'));
  const secret = await until('cửa sổ riêng tư', () => app.windows().find((w) => w.url().includes('?private')));
  await until('sẵn sàng', () => secret.evaluate(async () => (await window.webcrm.getState()).tabs.length > 0));
  await secret.evaluate(() => window.webcrm.navigate('http://xemporn.vn/'));
  await secret.getByRole('heading', { name: 'Trang này đã bị chặn' }).waitFor();
  await secret.evaluate(() => window.webcrm.command('close-window')).catch(() => undefined);
});
await test('mở lại ứng dụng khi tab cuối là trang bị chặn: ứng dụng vẫn chạy bình thường', async () => {
  await quit();
  requests.length = 0;
  await start();
  await go('http://lua-dao.vn/');
  await blocked('danger', 'lua-dao.vn');
  assert.deepEqual(sent('lua-dao.vn'), []);
});
await test('giao diện không có lỗi', async () => assert.deepEqual(pageErrors, []));

await quit().catch(() => undefined);
server.close();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${failed} hỏng`);
process.exit(failed ? 1 : 0);
