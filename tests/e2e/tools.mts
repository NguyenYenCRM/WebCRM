/** Giai đoạn 5 trên ứng dụng thật: cài đặt, trang tab mới, thanh bên, công cụ trang. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-cong-cu-'));

const headers = new Map<string, IncomingHttpHeaders>();
const TITLES: Record<string, string> = { '/': 'Trang nhà', '/bai': 'Bài đọc', '/khac': 'Trang khác' };
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  headers.set(pathname, req.headers);
  if (pathname === '/cookie') res.setHeader('set-cookie', 'a=1; Max-Age=9999');
  res.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><title>${TITLES[pathname] ?? pathname}</title>
    <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'><circle cx='4' cy='4' r='4' fill='green'/></svg>">
    <style>@media (prefers-color-scheme: dark) { body { background: rgb(1, 2, 3) } }</style>
    <h1>${TITLES[pathname] ?? pathname}</h1><p>Bình an cho anh em. Bình an của Thầy. Thầy ban bình an.</p>`);
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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
  app = await _electron.launch({ args: ['.', `--user-data-dir=${join(work, 'du-lieu')}`, '--no-proxy-server'], env, colorScheme: null });
  ui = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
  ui.setDefaultTimeout(20_000);
  ui.on('pageerror', (e) => pageErrors.push(e.message));
  ui.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
  await until('sẵn sàng', async () => (await state()).tabs.length > 0);
}
async function quit(): Promise<void> {
  const exited = new Promise((done) => app.process().once('exit', done));
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
  await exited;
}
const visit = async (path: string): Promise<void> => {
  await ui.evaluate((u) => window.webcrm.navigate(u), base + path);
  await until(path, async () => { const t = await active(); return t.url === base + path && t.title === (TITLES[path] ?? path) && !t.loading; });
};
const web = (path: string) => until('trang', () => app.windows().find((w) => w.url() === base + path));
const press = (keyCode: string, modifiers: string[] = []) => app.evaluate(({ webContents }, { keyCode, modifiers }) => {
  const target = webContents.getFocusedWebContents() ?? webContents.getAllWebContents()[0]!;
  for (const type of ['keyDown', 'keyUp'] as const) target.sendInputEvent({ type, keyCode, modifiers: modifiers as never });
}, { keyCode, modifiers });
const mod = process.platform === 'darwin' ? 'meta' : 'control';
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 400));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
const section = async (name: string): Promise<void> => {
  await ui.getByRole('button', { name: 'Cài đặt', exact: true }).first().click();
  await ui.getByRole('navigation', { name: 'Nhóm cài đặt' }).getByRole('button', { name }).click();
};
const pageTop = () => app.evaluate(({ BaseWindow }) => {
  const visible = BaseWindow.getAllWindows()[0]!.contentView.children.filter((v) => v.getVisible());
  return visible.length === 2 ? visible.find((v) => (v as Electron.WebContentsView).webContents.getURL().startsWith('http'))!.getBounds() : null;
});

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
    await shot(`loi-cc-${failed}`).catch(() => undefined);
  }
}

await start();

await test('tìm trong trang: đếm, chuyển kết quả, không thấy, Esc đóng', async () => {
  await visit('/bai');
  await ui.evaluate(() => window.webcrm.command('focus-page'));
  await press('f', [mod]);
  const bar = ui.getByRole('search', { name: 'Tìm trong trang' });
  const box = bar.getByLabel('Nội dung cần tìm');
  await until('con trỏ', () => box.evaluate((e) => e === document.activeElement));
  await box.pressSequentially('bình an', { delay: 30 });
  await bar.getByText('1 / 3').waitFor();
  assert.ok(await box.evaluate((e) => e === document.activeElement), 'tìm không làm mất con trỏ');
  await box.press('Enter');
  await bar.getByText('2 / 3').waitFor();
  await shot('21-tim-trong-trang');
  await box.press('Shift+Enter');
  await bar.getByText('1 / 3').waitFor();
  await press('F3', ['shift']);
  await bar.getByText('3 / 3').waitFor();
  await box.fill('không có đâu');
  await bar.getByText('Không tìm thấy').waitFor();
  await box.press('Escape');
  await bar.waitFor({ state: 'detached' });
  assert.equal((await active()).find, null);
});
await test('thu phóng bằng phím, hiện phần trăm, nhớ theo website, về 100%', async () => {
  await ui.evaluate(() => window.webcrm.command('focus-page'));
  await press('=', [mod]);
  await press('=', [mod]);
  await until('125%', async () => (await active()).zoom === 125);
  await until('trang thật sự lớn hơn', async () => (await web('/bai')).evaluate(() => Math.round(devicePixelRatio * 100) === 125));
  await visit('/khac');
  assert.equal((await active()).zoom, 125, 'trang khác của cùng website giữ mức thu phóng');
  await press('-', [mod]);
  await until('110%', async () => (await active()).zoom === 110);
  await ui.getByRole('button', { name: /Thu phóng 110%/ }).click();
  await until('100%', async () => (await active()).zoom === 100);
});
await test('lưu trang thành PDF thật', async () => {
  const file = join(work, 'trang.pdf');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = (async (_w: unknown, o: { defaultPath: string }) => {
      (globalThis as never as { suggested: string }).suggested = o.defaultPath;
      return { canceled: false, filePath: file };
    }) as never;
  }, file);
  await ui.evaluate(() => window.webcrm.command('save-pdf'));
  await ui.getByText('Đã lưu PDF vào').waitFor();
  assert.equal(readFileSync(file).subarray(0, 5).toString(), '%PDF-');
  assert.match(await app.evaluate(() => (globalThis as never as { suggested: string }).suggested), /Trang khác\.pdf$/);
  await ui.getByRole('button', { name: 'Ẩn thông báo' }).click();
});
await test('in: gọi hộp thoại in của hệ điều hành với đúng trang', async () => {
  await app.evaluate(({ webContents }) => {
    const target = webContents.getAllWebContents().find((c) => c.getURL().startsWith('http'))!;
    target.print = ((o: { silent?: boolean }, done: (ok: boolean, reason: string) => void) => {
      (globalThis as never as { printed: unknown }).printed = o.silent ?? false;
      done(false, 'no printers');
    }) as never;
  });
  await press('p', [mod]);
  await ui.getByText('Không in được trang này').waitFor();
  assert.equal(await app.evaluate(() => (globalThis as never as { printed: unknown }).printed), false, 'không in thẳng mà không hỏi');
  await ui.getByRole('button', { name: 'Ẩn thông báo' }).click();
});
await test('xem mã nguồn mở tab mới, không ghi vào lịch sử', async () => {
  const count = (await state()).tabs.length;
  const visits = () => ui.evaluate(() => window.webcrm.history.list({ text: '', limit: 50 }).then((h) => h.length));
  const before = await visits();
  await ui.evaluate(() => window.webcrm.command('view-source'));
  await until('tab mã nguồn', async () => { const t = await active(); return (await state()).tabs.length === count + 1 && t.url.startsWith('view-source:') && !t.loading; });
  // Electron 32 không cho chạy mã trong trang view-source, nên ở đó chỉ kiểm tra tab.
  if (process.env['WEBCRM_LEGACY'] !== '1') {
    const text = await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((c) => c.getURL().startsWith('view-source:'))!.executeJavaScript('document.body.innerText'));
    assert.match(text, /<!doctype html>/i);
  }
  assert.equal(await visits(), before);
  await press('w', [mod]);
  await until('đóng', async () => (await state()).tabs.length === count);
});
await test('công cụ nhà phát triển mở, đóng, và tắt được trong cài đặt', async () => {
  const opened = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().some((c) => c.isDevToolsOpened()));
  await ui.evaluate(() => window.webcrm.command('toggle-dev-tools'));
  await until('mở', opened);
  await ui.evaluate(() => window.webcrm.command('toggle-dev-tools'));
  await until('đóng', async () => !(await opened()));
  await ui.evaluate(() => window.webcrm.settings.set('tools.devTools', false));
  await ui.evaluate(() => window.webcrm.command('toggle-dev-tools'));
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(await opened(), false);
});
await test('F11: trang phủ cả màn hình; Esc thoát ra', async () => {
  const before = (await pageTop())!;
  await ui.evaluate(() => window.webcrm.command('focus-page'));
  await ui.evaluate(() => window.webcrm.command('toggle-fullscreen'));
  await until('phủ', async () => (await state()).fullscreen && (await pageTop())?.y === 0);
  await press('Escape');
  await until('thoát', async () => !(await state()).fullscreen && (await pageTop())?.y === before.y);
});

await test('cài đặt mở thành một tab, không mở trùng, có địa chỉ và Back/Forward', async () => {
  const count = (await state()).tabs.length;
  await press(',', [mod]);
  await until('tab cài đặt', async () => (await active()).page === 'settings');
  await ui.getByRole('heading', { name: 'Chung' }).waitFor();
  await shot('22-cai-dat');
  await ui.getByRole('tab').first().click();
  await press(',', [mod]);
  await until('quay lại tab cũ', async () => (await active()).page === 'settings');
  assert.equal((await state()).tabs.length, count + 1);
  assert.equal((await active()).url, 'webcrm://settings/');
  await visit('/');
  await ui.evaluate(() => window.webcrm.command('back'));
  await until('lùi về cài đặt', async () => (await active()).page === 'settings');
});
await test('màu nhấn, cỡ giao diện và sáng/tối có tác dụng thật', async () => {
  await section('Giao diện');
  const color = () => ui.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-blue-600'));
  const blue = await color();
  await ui.getByRole('radio', { name: 'Xanh ngọc' }).click();
  await until('đổi màu', async () => (await color()) !== blue && (await color()) !== '');
  const height = () => ui.evaluate(() => document.querySelector('header')!.getBoundingClientRect().height);
  const normal = await height();
  await ui.getByLabel('Cỡ giao diện').selectOption('125');
  await until('lớn hơn', async () => Math.abs((await height()) - normal * 1.25) < 2);
  await ui.getByLabel('Sáng hay tối').selectOption('dark');
  await until('tối', () => ui.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches));
  await shot('23-cai-dat-toi');
  await ui.evaluate((u) => window.webcrm.navigate(u, true), `${base}/bai`);
  await until('trang', async () => (await active()).title === 'Bài đọc');
  assert.equal(await (await web('/bai')).evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(1, 2, 3)', 'website cũng nhận chế độ tối');
  const y = (await until('vùng web', pageTop)).y;
  assert.equal(y, Math.round(await height()), 'trang web nằm đúng dưới khung đã phóng to');
  await section('Giao diện');
  await ui.getByLabel('Cỡ giao diện').selectOption('100');
  await ui.getByLabel('Sáng hay tối').selectOption('light');
  await ui.getByRole('radio', { name: 'Xanh dương' }).click();
  await until('màu cũ', async () => (await color()) === blue);
});
await test('thanh bên bật từ nút trên khung, đẩy trang sang phải, mở được từng mục', async () => {
  await visit('/bai');
  await ui.getByRole('button', { name: 'Hiện thanh bên' }).click();
  const bar = ui.getByRole('navigation', { name: 'Thanh bên' });
  await until('dời 48', async () => (await pageTop())?.x === 48);
  await bar.getByRole('button', { name: 'Lịch sử' }).click();
  await until('dời thêm bảng', async () => (await pageTop())?.x === 388);
  await shot('24-thanh-ben');
  await bar.getByRole('button', { name: 'Lịch sử' }).click();
  await until('đóng bảng', async () => (await pageTop())?.x === 48);
  await bar.getByRole('button', { name: 'Hồ sơ' }).click();
  await ui.getByRole('dialog', { name: 'Hồ sơ' }).getByRole('button', { name: 'Đóng' }).click();
  await ui.getByRole('button', { name: 'Ẩn thanh bên' }).click();
  await until('ẩn', async () => (await pageTop())?.x === 0);
});

const newTab = async () => {
  await ui.evaluate(() => window.webcrm.command('new-tab'));
  await until('tab mới', async () => (await active()).page === 'newtab');
  return ui.getByRole('main');
};
await test('trang tab mới: website gần đây, yêu thích, thêm, sửa, xóa lối tắt', async () => {
  await visit('/bai');
  await ui.evaluate(() => window.webcrm.bookmarks.addCurrent());
  const main = await newTab();
  await main.getByRole('region', { name: 'Yêu thích' }).getByText('Bài đọc').waitFor();
  const recent = main.getByRole('region', { name: 'Truy cập gần đây' });
  assert.equal(await recent.getByRole('listitem').count(), 1, 'mỗi website một dòng');
  assert.ok(await recent.locator('img').count(), 'có biểu tượng website');
  const add = async (address: string, title: string): Promise<void> => {
    await main.getByRole('button', { name: 'Thêm lối tắt' }).click();
    const dialog = ui.getByRole('dialog', { name: 'Thêm lối tắt' });
    await dialog.getByLabel('Địa chỉ').fill(address);
    await dialog.getByLabel('Tên (có thể để trống)').fill(title);
    await dialog.getByRole('button', { name: 'Lưu' }).click();
  };
  await add('không phải địa chỉ', 'x');
  await ui.getByRole('alert').getByText('không hợp lệ').waitFor();
  await ui.getByRole('dialog').getByRole('button', { name: 'Hủy' }).click();
  await add('vatican.va', 'Tòa Thánh');
  await add(`${base}/khac`, '');
  const tiles = main.getByRole('region', { name: 'Lối tắt' });
  await tiles.getByText('127.0.0.1').waitFor();
  await tiles.getByText('Tòa Thánh').hover();
  await shot('25-tab-moi');
  await tiles.getByText('127.0.0.1').hover();
  await tiles.getByRole('button', { name: 'Sửa lối tắt 127.0.0.1' }).click();
  await ui.getByLabel('Tên (có thể để trống)').fill('Máy tôi');
  await ui.getByRole('dialog').getByRole('button', { name: 'Lưu' }).click();
  await tiles.getByText('Tòa Thánh').hover();
  await tiles.getByRole('button', { name: 'Xóa lối tắt Tòa Thánh' }).click();
  await until('còn một', async () => (await ui.evaluate(() => window.webcrm.newTab.data())).shortcuts.length === 1);
  await tiles.getByText('Máy tôi').click();
  await until('mở lối tắt', async () => (await active()).title === 'Trang khác');
});
await test('trang tab mới: rê chuột hiện nút xóa ở từng dòng, hoàn tác được', async () => {
  const bar = () => ui.evaluate(async () => (await window.webcrm.bookmarks.tree())[0]!.children.map((n) => n.title).join());
  const folder = await ui.evaluate(async () => (await window.webcrm.bookmarks.tree())[0]!.id);
  await ui.evaluate((id) => window.webcrm.bookmarks.addPage({ url: 'https://sau.vn/', title: 'Dấu sau' }, id), folder);
  const before = await bar();
  const main = await newTab();
  const undo = ui.getByRole('button', { name: 'Hoàn tác' });

  const favorites = main.getByRole('region', { name: 'Yêu thích' });
  const trash = favorites.getByRole('button', { name: 'Xóa dấu trang: Bài đọc' });
  await ui.mouse.move(0, 0);
  assert.equal(await trash.evaluate((b) => getComputedStyle(b).opacity), '0', 'chỉ hiện khi rê chuột');
  await favorites.getByText('Bài đọc').hover();
  await until('nút xóa hiện', () => trash.evaluate((b) => getComputedStyle(b).opacity === '1'));
  await shot('29-xoa-o-tab-moi');
  await trash.click();
  await until('đã xóa', async () => !(await bar()).includes('Bài đọc'));
  await undo.waitFor();
  await shot('29-hoan-tac');
  await undo.click();
  await until('về đúng chỗ cũ', async () => (await bar()) === before);

  const recent = main.getByRole('region', { name: 'Truy cập gần đây' });
  const visits = () => ui.evaluate(async () => (await window.webcrm.history.list({ text: '', limit: 1000 })).length);
  const count = await visits();
  const hide = async (): Promise<void> => {
    await recent.getByRole('listitem').first().hover();
    await recent.getByRole('button', { name: /^Xóa khỏi danh sách/ }).click();
    await recent.waitFor({ state: 'detached' });
  };
  await hide();
  await undo.click();
  await recent.waitFor();
  await hide();
  assert.equal(await visits(), count, 'lịch sử còn nguyên');
  await visit('/khac');
  await newTab();
  await recent.waitFor();
});
await test('kéo thả đổi thứ tự lối tắt', async () => {
  await ui.evaluate(() => window.webcrm.newTab.saveShortcut(null, 'Hai', 'https://hai.vn/'));
  const main = await newTab();
  const tiles = main.getByRole('region', { name: 'Lối tắt' });
  await tiles.getByText('Hai', { exact: true }).dragTo(tiles.getByText('Máy tôi'));
  await until('thứ tự mới', async () => (await ui.evaluate(() => window.webcrm.newTab.data())).shortcuts.map((s) => s.title).join() === 'Hai,Máy tôi');
});
await test('tùy chỉnh trang tab mới: ẩn mục, đổi nền có sẵn và nền từ ảnh', async () => {
  const main = await newTab();
  await main.getByRole('button', { name: 'Tùy chỉnh' }).click();
  await ui.getByRole('switch', { name: 'Ngày giờ' }).click();
  await ui.getByRole('radio', { name: 'Biển đêm' }).click();
  await newTab();
  assert.equal(await main.locator('time').count(), 0);
  assert.ok(await main.evaluate((e) => e.hasAttribute('data-dark')));
  const image = join(work, 'nen.png');
  execFileSync('convert', ['-size', '3000x2000', 'plasma:navy-gold', image]);
  await section('Trang tab mới');
  await ui.locator('input[type=file]').setInputFiles(image);
  await ui.getByRole('radio', { name: 'Ảnh của bạn' }).waitFor();
  await shot('26-hinh-nen');
  await newTab();
  await until('nền ảnh', () => main.evaluate((e) => e.style.background.includes('data:image/jpeg')));
  await shot('27-tab-moi-anh');
  await section('Trang tab mới');
  await ui.locator('input[type=file]').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('không phải ảnh') });
  await ui.getByRole('alert').getByText('Không đọc được ảnh').waitFor();
});

await test('ngôn ngữ và yêu cầu không theo dõi được gửi tới website', async () => {
  await visit('/bai');
  assert.equal(headers.get('/bai')!['dnt'], undefined);
  await section('Chung');
  await ui.getByLabel('Ngôn ngữ ưu tiên khi xem website').selectOption('fr');
  await section('Riêng tư và bảo mật');
  await ui.getByRole('switch', { name: 'Yêu cầu website không theo dõi' }).click();
  await until('đã bật', async () => (await state()).prefs['privacy.doNotTrack']);
  await until('có tín hiệu', async () => { await visit('/khac'); return headers.get('/khac')!['dnt'] === '1'; });
  assert.match(headers.get('/khac')!['accept-language'] ?? '', /^fr/);
  assert.equal(headers.get('/khac')!['sec-gpc'], '1');
});
await test('quyền mặc định "Luôn chặn" và tắt chặn cửa sổ bật lên', async () => {
  await section('Riêng tư và bảo mật');
  await ui.getByLabel('Vị trí').selectOption('deny');
  await ui.getByRole('switch', { name: 'Chặn cửa sổ bật lên' }).click();
  await until('đã đổi', async () => !(await state()).prefs['privacy.blockPopups']);
  await visit('/bai');
  const page = await web('/bai');
  assert.equal(await page.evaluate(() => new Promise((r) => navigator.geolocation.getCurrentPosition(() => r('ok'), (e) => r(e.code)))), 1);
  assert.equal((await state()).permissionPrompt, null);
  const count = (await state()).tabs.length;
  await page.evaluate(() => void setTimeout(() => open('/khac'), 0));
  await until('bật lên được', async () => { const t = await active(); return (await state()).tabs.length === count + 1 && t.title === 'Trang khác' && !t.loading; });
});
await test('danh sách website có cookie, xóa từng website', async () => {
  await visit('/cookie');
  await section('Riêng tư và bảo mật');
  await ui.getByRole('button', { name: 'Xóa dữ liệu của 127.0.0.1' }).click();
  await ui.getByText('Chưa có website nào lưu cookie').waitFor();
  await visit('/khac');
  assert.equal(headers.get('/khac')!.cookie, undefined);
});
await test('trang chủ riêng: từ chối địa chỉ sai, nút Trang chủ và lần khởi động sau đều dùng', async () => {
  await section('Chung');
  const box = ui.getByLabel('Trang chủ', { exact: true }).and(ui.locator('input'));
  await box.fill('đây không phải địa chỉ');
  await ui.getByRole('main').getByRole('button', { name: 'Lưu' }).click();
  await ui.getByRole('alert').getByText('không hợp lệ').waitFor();
  await box.fill(`${base}/`);
  await ui.getByRole('main').getByRole('button', { name: 'Lưu' }).click();
  await until('đã lưu', async () => (await state()).prefs['general.homepage'] === `${base}/`);
  await ui.getByLabel('Trang mở khi khởi động').selectOption('home');
  await newTab();
  await ui.getByRole('button', { name: 'Trang chủ' }).click();
  await until('trang chủ', async () => (await active()).title === 'Trang nhà');
  await quit();
  await start();
  await until('mở trang chủ', async () => { const s = await state(); return s.tabs.length === 1 && s.tabs[0]!.title === 'Trang nhà'; });
  assert.equal((await state()).prefs['newTab.background'], 'image', 'cài đặt còn nguyên sau khi mở lại');
  assert.equal((await ui.evaluate(() => window.webcrm.newTab.data())).shortcuts.length, 2);
});
await test('gõ webcrm://settings mở cài đặt; website thì không mở được', async () => {
  await visit('/bai');
  await (await web('/bai')).evaluate(() => { location.href = 'webcrm://settings/'; });
  await ui.getByText('Đã chặn một liên kết').waitFor();
  assert.equal((await active()).url, `${base}/bai`);
  await ui.evaluate(() => window.webcrm.navigate('webcrm://settings'));
  await until('cài đặt', async () => (await active()).page === 'settings');
});
await test('cửa sổ riêng tư: tab mới không lộ lối tắt hay website gần đây', async () => {
  await ui.evaluate(() => window.webcrm.command('new-private-window'));
  const other = await until('cửa sổ riêng tư', async () => {
    for (const w of app.windows().filter((w) => w !== ui && w.url().startsWith('webcrm://ui'))) {
      if ((await w.evaluate(() => window.webcrm.getState())).isPrivate) return w;
    }
    return null;
  });
  await other.getByRole('heading', { name: 'Cửa sổ riêng tư', exact: true }).waitFor();
  assert.equal(await other.getByText('Máy tôi').count(), 0);
  await other.evaluate(() => window.webcrm.command('close-window')).catch(() => undefined);
});
await test('IPC từ chối cài đặt sai', async () => {
  const calls = [
    `settings.set('khong.co', true)`, `settings.set('appearance.theme', 'hong')`, `settings.set('sidebar.show', 'yes')`, `settings.set('general.homepage', 'javascript:alert(1)')`,
    `settings.set('general.homepage', 'file:///etc/passwd')`, `settings.setBackgroundImage('data:text/html;base64,AAAA')`, `settings.setBackgroundImage('https://a.vn/x.jpg')`,
    `newTab.saveShortcut(null, 'x', 'javascript:alert(1)')`, `newTab.saveShortcut(null, 'x', 'file:///etc')`, `newTab.reorderShortcuts([1, 1])`, `newTab.removeShortcut(-1)`, `find.run('a', {})`
  ];
  for (const call of calls) assert.equal(await ui.evaluate(`window.webcrm.${call}.then(() => 'nhận', () => 'từ chối')`), 'từ chối', call);
});
await test('giao diện không báo lỗi', async () => assert.deepEqual(pageErrors, []));

await quit();
assert.ok(existsSync(join(work, 'du-lieu', 'webcrm.db')));
server.close();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${failed} lỗi. Ảnh chụp: ${SHOTS}`);
process.exit(failed ? 1 : 0);
