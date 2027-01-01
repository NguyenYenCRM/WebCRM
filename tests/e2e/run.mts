/**
 * Chạy ứng dụng thật (đã build) với một máy chủ web cục bộ và kiểm tra Giai đoạn 1-2.
 * Dùng: npm run test:e2e   (Linux không màn hình: xvfb-run -a npm run test:e2e)
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });

const page = (title: string, body: string): string =>
  `<!doctype html><html lang="vi"><meta charset="utf-8"><title>${title}</title><link rel="icon" href="/icon.svg">
   <style>body{font:18px sans-serif;margin:48px;max-width:640px}a,button{font:inherit}</style><h1>${title}</h1>${body}</html>`;

/** Electron 32 (bản cho máy Mac cũ) chỉ mở lại được trang hiện tại, không có các trang trước đó. */
const keepsHistory = process.env['WEBCRM_LEGACY'] !== '1';

const requests: string[] = [];
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  requests.push(`${req.headers.host}${req.url}`);
  const html = (text: string): void => void res.setHeader('content-type', 'text/html; charset=utf-8').end(text);
  switch (url.pathname) {
    case '/icon.svg':
      res.setHeader('content-type', 'image/svg+xml').end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#2563eb"/></svg>');
      break;
    case '/': html(page('Trang một', `<p><a id="next" href="/hai">Sang trang hai</a></p>
      <p><a id="blank" href="/hai" target="_blank">Mở trong tab mới</a></p>
      <p><button id="popup" onclick="window.child=window.open('/bat-len');document.title=window.child?'có opener':'null'">Cửa sổ bật lên</button></p>`)); break;
    case '/hai': html(page('Trang hai', '<p>Nội dung trang hai.</p>')); break;
    case '/bat-len': html(page('Cửa sổ con', '<script>document.body.append(window.opener?"có opener":"không")</script>')); break;
    case '/tu-bat': html(page('Trang tự bật', '<script>window.open("/bat-len")</script>')); break;
    case '/xin-quyen': html(page('Xin quyền', '<script>navigator.geolocation.getCurrentPosition(()=>document.title="CẤP",()=>document.title="từ chối")</script>')); break;
    case '/tim': html(page(`Kết quả: ${url.searchParams.get('q')}`, '')); break;
    case '/chua-luu': html(page('Chưa lưu', '<input id="o"><script>onbeforeunload=(e)=>e.preventDefault()</script>')); break;
    case '/toan-man': html(page('Toàn màn hình', '<button onclick="document.documentElement.requestFullscreen()">Toàn màn hình</button>')); break;
    case '/cham': setTimeout(() => html(page('Chậm', '')), 5000); break;
    default: res.statusCode = 404; html(page('404', ''));
  }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const port = (server.address() as AddressInfo).port;
const base = `http://127.0.0.1:${port}`;

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;
const userData = mkdtempSync(join(tmpdir(), 'webcrm-'));
const launch = (): Promise<ElectronApplication> => _electron.launch({
  args: ['.', `--user-data-dir=${userData}`, `--host-resolver-rules=MAP *.vn:443 127.0.0.1:${port}, MAP *.vn:80 127.0.0.1:${port}, MAP *.com ~NOTFOUND`, '--no-proxy-server'],
  env,
  // Playwright mặc định ép giao diện sáng; null để theo cài đặt thật.
  colorScheme: null
});
const app = await launch();
const logs: string[] = [];
app.process().stderr?.on('data', (d: Buffer) => logs.push(d.toString()));

async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve(probe()).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const ui: Page = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
const pageErrors: string[] = [];
ui.setDefaultTimeout(20_000);
ui.on('pageerror', (e) => pageErrors.push(e.message));
ui.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));

const state = () => ui.evaluate(() => window.webcrm.getState());
const active = async () => { const s = await state(); return s.tabs.find((t) => t.id === s.activeTabId)!; };
const contentsCount = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().length);
const address = ui.getByRole('combobox', { name: 'Thanh địa chỉ' });
const go = async (text: string): Promise<void> => { await address.click(); await address.fill(text); await address.press('Enter'); };
const web = (path: string) => until(`trang ${path}`, () => app.windows().find((w) => w.url().endsWith(path)));
/** Chụp cả cửa sổ gồm giao diện và trang web, qua màn hình thật (Xvfb) nếu có lệnh import. */
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 500));
  const { execFileSync } = await import('node:child_process');
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
/** Bấm phím ở mức webContents đang được chọn, đi qua before-input-event như phím thật. */
const press = (keyCode: string, modifiers: string[]) => app.evaluate(({ webContents }, { keyCode, modifiers }) => {
  const target = webContents.getFocusedWebContents() ?? webContents.getAllWebContents()[0]!;
  for (const type of ['keyDown', 'keyUp'] as const) target.sendInputEvent({ type, keyCode, modifiers: modifiers as never });
}, { keyCode, modifiers });
const mod = process.platform === 'darwin' ? 'meta' : 'control';

let passed = 0;
let failed = 0;
async function test(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    passed++;
    console.log(`✓ ${name}`);
  } catch (error) {
    failed++;
    console.log(`✗ ${name}\n  ${error instanceof Error ? error.message : String(error)}`);
    await shot(`loi-${failed}`).catch(() => undefined);
  }
}

await test('khởi động với một tab mới, con trỏ ở thanh địa chỉ', async () => {
  const s = await until('tab đầu', async () => { const s = await state(); return s.tabs.length === 1 && !s.tabs[0]!.loading ? s : null; });
  assert.equal(s.tabs[0]!.title, 'Tab mới');
  assert.equal(await contentsCount(), 2, 'một view giao diện và một view tab');
  await until('focus', () => ui.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Thanh địa chỉ'));
  await shot('1-tab-moi');
});
await test('website không thấy Node.js hay API của WebCRM', async () => {
  await go(base);
  const w = await web(`${port}/`);
  assert.deepEqual(await w.evaluate(() => [typeof (globalThis as never as { require: unknown }).require, typeof (globalThis as never as { process: unknown }).process, typeof window.webcrm]), ['undefined', 'undefined', 'undefined']);
  assert.doesNotMatch(await w.evaluate(() => navigator.userAgent), /electron|webcrm/i);
  assert.equal(await w.evaluate(() => fetch('webcrm://ui/index.html').then(() => 'đọc được', () => 'bị chặn')), 'bị chặn');
  assert.equal(await w.evaluate(() => fetch('webcrm://newtab/').then(() => 'đọc được', () => 'bị chặn')), 'bị chặn');
});
await test('mở trang, hiện tiêu đề và favicon', async () => {
  const t = await until('favicon', async () => { const t = await active(); return t.favicon ? t : null; });
  assert.equal(t.title, 'Trang một');
  assert.match(t.favicon!, /^data:image\/svg\+xml;base64,/);
  await shot('2-trang-web');
});
await test('Back, Forward, Reload', async () => {
  await (await web(`${port}/`)).click('#next');
  await until('trang hai', async () => (await active()).title === 'Trang hai');
  await ui.getByRole('button', { name: 'Quay lại' }).click();
  await until('lùi', async () => { const t = await active(); return t.title === 'Trang một' && t.canGoForward; });
  await ui.getByRole('button', { name: 'Tiến tới' }).click();
  await until('tiến', async () => (await active()).title === 'Trang hai');
  assert.ok((await active()).favicon, 'giữ favicon sau Back/Forward');
  const before = requests.length;
  await ui.getByRole('button', { name: 'Tải lại' }).click();
  await until('tải lại', () => requests.slice(before).some((r) => r.endsWith('/hai')));
});
await test('vùng web nằm ngay dưới khung giao diện và theo kích thước cửa sổ', async () => {
  const measure = () => app.evaluate(({ BaseWindow }) => {
    const win = BaseWindow.getAllWindows()[0]!;
    const { width, height } = win.getContentBounds();
    return { width, height, views: win.contentView.children.map((v) => ({ ...v.getBounds(), visible: v.getVisible() })) };
  });
  const top = await ui.evaluate(() => document.querySelector('header')!.getBoundingClientRect().height);
  for (const [w, h] of [[1000, 700], [1280, 820]] as const) {
    await app.evaluate(({ BaseWindow }, size) => BaseWindow.getAllWindows()[0]!.setContentSize(size[0], size[1]), [w, h] as const);
    await until(`kích thước ${w}`, async () => {
      const m = await measure();
      const v = m.views.at(-1)!;
      return m.width === w && v.visible && v.x === 0 && v.y === top && v.width === w && v.height === h - top;
    });
  }
});
await test('liên kết target=_blank mở tab mới; window.open giữ được opener', async () => {
  await go(base);
  const w = await until('trang một', async () => (await active()).title === 'Trang một' && app.windows().find((x) => x.url() === `${base}/`));
  await w.click('#blank');
  await until('tab thứ hai', async () => { const s = await state(); return s.tabs.length === 2 && (await active()).title === 'Trang hai'; });
  await ui.getByRole('tab').first().click();
  await w.click('#popup');
  const child = await web('/bat-len');
  assert.match(await child.evaluate(() => document.body.innerText), /có opener/);
  assert.equal((await state()).tabs.length, 3);
});
await test('cửa sổ tự bật lên bị chặn và có thông báo', async () => {
  const count = (await state()).tabs.length;
  await go(`${base}/tu-bat`);
  await until('thông báo', async () => (await state()).notices.some((n) => n.popupUrl?.endsWith('/bat-len')));
  assert.equal((await state()).tabs.length, count);
  await shot('5-chan-popup');
  await ui.getByRole('button', { name: 'Ẩn thông báo' }).click();
});
await test('quyền nhạy cảm không được tự cấp; bấm Chặn thì trang bị từ chối', async () => {
  await go(`${base}/xin-quyen`);
  await ui.getByRole('alertdialog', { name: 'Yêu cầu quyền' }).getByRole('button', { name: 'Chặn' }).click();
  await until('từ chối', async () => (await active()).title === 'từ chối');
});
await test('chuyển tab bằng chuột và Ctrl+Tab, Ctrl+1', async () => {
  const { tabs } = await state();
  await ui.getByRole('tab').nth(1).click();
  await until('tab 2', async () => (await state()).activeTabId === tabs[1]!.id);
  const visible = await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.contentView.children.filter((v) => v.getVisible()).length);
  assert.equal(visible, 2, 'chỉ giao diện và tab đang chọn được hiện');
  await press('Tab', ['control']);
  await until('tab 3', async () => (await state()).activeTabId === tabs[2]!.id);
  await press('Tab', ['control']);
  await until('vòng về tab 1', async () => (await state()).activeTabId === tabs[0]!.id);
  await press('2', [mod]);
  await until('phím số', async () => (await state()).activeTabId === tabs[1]!.id);
});
await test('kéo thả đổi vị trí tab', async () => {
  const before = (await state()).tabs.map((t) => t.id);
  const a = (await ui.getByRole('tab').nth(0).boundingBox())!;
  const c = (await ui.getByRole('tab').nth(2).boundingBox())!;
  await ui.mouse.move(a.x + 40, a.y + 10);
  await ui.mouse.down();
  await ui.mouse.move(c.x + c.width - 10, a.y + 10, { steps: 8 });
  await ui.mouse.up();
  await until('thứ tự mới', async () => (await state()).tabs.map((t) => t.id).join() === [before[1], before[2], before[0]].join());
});
await test('đóng tab giải phóng WebContentsView; khôi phục giữ lịch sử', async () => {
  await go(base);
  await until('một', async () => (await active()).title === 'Trang một');
  await go(`${base}/hai`);
  await until('hai', async () => { const t = await active(); return t.title === 'Trang hai' && !t.loading; });
  const [count, tabs] = [await contentsCount(), (await state()).tabs.length];
  await press('w', [mod]);
  await until('đã đóng', async () => (await state()).tabs.length === tabs - 1 && (await contentsCount()) === count - 1);
  await press('t', [mod, 'shift']);
  await until('khôi phục', async () => { const t = await active(); return t.title === 'Trang hai' && t.canGoBack === keepsHistory; });
  if (!keepsHistory) return;
  await ui.getByRole('button', { name: 'Quay lại' }).click();
  await until('lùi trong tab khôi phục', async () => (await active()).title === 'Trang một');
});
await test('tự thử http:// khi website không có https://', async () => {
  await go('vidu.vn');
  await until('http', async () => { const t = await active(); return t.url === 'http://vidu.vn/' && t.title === 'Trang một'; });
});
await test('trang lỗi hiện rõ và không che giao diện', async () => {
  await go('https://khongco.com/');
  const t = await until('lỗi', async () => { const t = await active(); return t.error ? t : null; });
  assert.equal(t.url, 'https://khongco.com/');
  await ui.getByRole('heading', { name: 'Không mở được trang này' }).waitFor();
  await shot('6-trang-loi');
});
await test('từ khóa dùng công cụ mặc định (Google)', async () => {
  await go('giáo lý hội thánh');
  await until('google', async () => (await active()).url === `https://www.google.com/search?q=${encodeURIComponent('giáo lý hội thánh')}`);
});
await test('thêm công cụ tìm kiếm tùy chỉnh, đặt mặc định và dùng được', async () => {
  await ui.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await ui.getByRole('button', { name: 'Công cụ tìm kiếm' }).click();
  await ui.getByLabel('Tên công cụ').fill('Thử');
  await ui.getByLabel('URL tìm kiếm').fill('http://tim.vn/tim');
  await ui.getByRole('button', { name: 'Thêm', exact: true }).click();
  await ui.getByText('có %s ở chỗ của từ khóa').waitFor();
  await ui.getByLabel('URL tìm kiếm').fill('http://tim.vn/tim?q=%s');
  await ui.getByRole('button', { name: 'Thêm', exact: true }).click();
  await ui.getByRole('radio', { name: /Thử/ }).check();
  await shot('4-cong-cu-tim-kiem');
  await press('w', [mod]);
  await until('đóng tab cài đặt', async () => (await active()).page !== 'settings');
  await go('lễ tro 2027');
  await until('kết quả', async () => (await active()).title === 'Kết quả: lễ tro 2027');
});
await test('gợi ý phủ lên trang web, chọn bằng phím', async () => {
  await address.click();
  await address.pressSequentially('trang', { delay: 40 });
  await ui.getByRole('option', { name: /Trang hai/ }).waitFor();
  assert.equal(await address.inputValue(), 'trang', 'không mất ký tự khi gõ ngay sau khi bấm');
  assert.equal(await ui.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Thanh địa chỉ');
  const topIsUi = await app.evaluate(({ BaseWindow, WebContentsView }) => {
    const v = BaseWindow.getAllWindows()[0]!.contentView.children.at(-1);
    return v instanceof WebContentsView && v.webContents.getURL().startsWith('webcrm://ui');
  });
  assert.equal(topIsUi, true);
  await shot('3-goi-y');
  await address.press('ArrowDown');
  await address.press('ArrowDown');
  await address.press('Enter');
  await until('mở mục lịch sử', async () => /Trang/.test((await active()).title) && !(await active()).url.includes('/tim'));
});
await test('mở tab mới là gõ tìm kiếm được ngay ở thanh địa chỉ', async () => {
  await press('t', [mod]);
  await until('tải xong', async () => { const t = await active(); return t.page === 'newtab' && !t.loading; });
  await until('con trỏ ở thanh địa chỉ sau khi trang tab mới tải xong', () =>
    app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL().startsWith('webcrm://ui')));
  assert.equal(await ui.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Thanh địa chỉ');
  await address.pressSequentially('chúa nhật');
  await address.press('Enter');
  await until('kết quả', async () => (await active()).title === 'Kết quả: chúa nhật');
});
/** Mở menu gốc rồi chọn một mục theo nhãn, không cần vẽ menu của hệ điều hành. */
const choose = (label: string) => app.evaluate(({ Menu }, label) => {
  const item = (globalThis as never as { lastMenu: Electron.Menu }).lastMenu.items.find((i) => i.label === label);
  if (!item?.enabled) throw new Error(`Không có mục "${label}"`);
  item.click();
  return Menu !== undefined;
}, label);
await test('menu tab: nhân bản, ghim, tắt tiếng, đóng các tab khác', async () => {
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function (this: Electron.Menu) { (globalThis as never as { lastMenu: Electron.Menu }).lastMenu = this; };
  });
  const menuOn = async () => ui.evaluate((id) => window.webcrm.tabCommand('show-menu', id), (await active()).id);
  const n = (await state()).tabs.length;
  await go(`${base}/hai`);
  await until('hai', async () => { const t = await active(); return t.title === 'Trang hai' && !t.loading; });
  await menuOn(); await choose('Nhân bản tab');
  await until('nhân bản', async () => { const s = await state(); return s.tabs.length === n + 1 && (await active()).title === 'Trang hai' && (await active()).canGoBack === keepsHistory; });
  await menuOn(); await choose('Ghim tab');
  await until('ghim lên đầu', async () => { const s = await state(); return s.tabs[0]!.pinned && s.tabs[0]!.id === s.activeTabId; });
  await menuOn(); await choose('Tắt tiếng tab');
  await until('tắt tiếng', async () => (await active()).muted);
  await shot('8-ghim-tab');
  await menuOn(); await choose('Bỏ ghim tab');
  await menuOn(); await choose('Đóng các tab khác');
  await until('còn một', async () => (await state()).tabs.length === 1);
  await ui.evaluate(() => window.webcrm.command('restore-tab'));
  await until('khôi phục', async () => (await state()).tabs.length === 2);
});
await test('chuột phải để dán địa chỉ chép từ nơi khác: thanh địa chỉ, ô trong trang, chỗ trống', async () => {
  const labels = () => app.evaluate(() => (globalThis as never as { lastMenu?: Electron.Menu }).lastMenu?.items.map((i) => i.label) ?? []);
  const copy = (text: string) => app.evaluate(async ({ clipboard }, t) => { await clipboard.writeText(t); (globalThis as never as { lastMenu?: unknown }).lastMenu = undefined; }, text);
  await ui.evaluate(() => window.webcrm.command('new-tab'));
  await until('tab mới', async () => (await active()).page === 'newtab');

  await copy(`${base}/hai`);
  await address.click({ button: 'right' });
  await until('menu', async () => (await labels()).includes('Dán'));
  assert.deepEqual(await labels(), ['Hoàn tác', 'Cắt', 'Sao chép', 'Dán', 'Dán và mở địa chỉ', 'Chọn tất cả']);
  await choose('Dán');
  await until('đã dán', async () => (await address.inputValue()) === `${base}/hai`);
  await copy('kinh lạy cha');
  await address.click({ button: 'right' });
  await until('menu tìm', async () => (await labels()).includes('Dán và tìm kiếm'));
  await copy(`${base}/hai`);
  await address.click({ button: 'right' });
  await until('menu mở', async () => (await labels()).includes('Dán và mở địa chỉ'));
  await choose('Dán và mở địa chỉ');
  await until('đã mở', async () => { const t = await active(); return t.title === 'Trang hai' && !t.loading; });
  await until('thanh địa chỉ theo trang', async () => (await address.inputValue()).includes('/hai'));

  await go(`${base}/chua-luu`);
  const w = await web('/chua-luu');
  await copy('https://vi.wikipedia.org/');
  await w.click('#o', { button: 'right' });
  await until('menu ô nhập', async () => (await labels()).includes('Dán'));
  await choose('Dán');
  await until('dán vào trang', async () => (await w.inputValue('#o')) === 'https://vi.wikipedia.org/');
  await w.evaluate(() => { onbeforeunload = null; });

  await ui.evaluate(() => window.webcrm.command('new-tab'));
  await until('tab mới', async () => (await active()).page === 'newtab');
  await copy(`${base}/hai`);
  await ui.getByRole('heading', { name: 'WebCRM' }).click({ button: 'right' });
  await until('menu chỗ trống', async () => (await labels()).includes('Dán và mở địa chỉ'));
  await choose('Dán và mở địa chỉ');
  await until('đã mở', async () => { const t = await active(); return t.title === 'Trang hai' && !t.loading; });
  const s = await state();
  await ui.evaluate((id) => window.webcrm.tabCommand('close', id), s.activeTabId!);
  await until('đóng', async () => (await state()).tabs.length === s.tabs.length - 1);
  await ui.evaluate((id) => window.webcrm.tabCommand('close', id), (await active()).id);
  await until('đóng', async () => (await state()).tabs.length === s.tabs.length - 2);
});
await test('menu trang: mở liên kết trong tab nền và cửa sổ mới', async () => {
  await go(base);
  await until('một', async () => { const t = await active(); return t.title === 'Trang một' && !t.loading; });
  const w = app.windows().find((x) => x.url() === `${base}/`)!;
  const [id, n] = [(await state()).activeTabId, (await state()).tabs.length];
  await w.click('#next', { button: 'right' });
  await until('mở nền', () => choose('Mở liên kết trong tab mới'));
  await until('tab nền', async () => { const s = await state(); return s.tabs.length === n + 1 && s.activeTabId === id; });
});
await test('trang có dữ liệu chưa lưu: hỏi trước khi đóng tab', async () => {
  await go(`${base}/chua-luu`);
  await (await web('/chua-luu')).click('#o');
  const n = (await state()).tabs.length;
  const answer = (choice: number) => app.evaluate(({ dialog }, choice) => { dialog.showMessageBoxSync = () => choice; }, choice);
  await answer(1);
  await press('w', [mod]);
  await new Promise((r) => setTimeout(r, 3500));
  assert.equal((await state()).tabs.length, n, 'chọn Ở lại thì tab còn nguyên');
  await answer(0);
  await press('w', [mod]);
  await until('đóng', async () => (await state()).tabs.length === n - 1);
});
await test('toàn màn hình từ trang web phủ hết cửa sổ', async () => {
  await go(`${base}/toan-man`);
  const w = await web('/toan-man');
  await w.click('button');
  const covers = () => app.evaluate(({ BaseWindow }) => {
    const win = BaseWindow.getAllWindows()[0]!;
    return win.contentView.children.filter((v) => v.getVisible()).every((v) => v.getBounds().y === 0);
  });
  await until('vào toàn màn hình', () => w.evaluate(() => document.fullscreenElement !== null));
  await until('phủ', covers);
  await w.evaluate(() => document.exitFullscreen());
  await until('trở lại', async () => !(await covers()));
});
await test('mở trang trong tab mới thì con trỏ nằm ở trang', async () => {
  await ui.evaluate((u) => window.webcrm.navigate(u, true), `${base}/hai`);
  await until('focus trang', () => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL().endsWith('/hai')));
});
await test('giao diện tối', async () => {
  await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark'; });
  await press('t', [mod]);
  await shot('9-giao-dien-toi');
  await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'system'; });
  await go('tim.vn/tim?q=xong');
  await until('xong', async () => (await active()).title === 'Kết quả: xong');
});
await test('dừng tải trang chậm', async () => {
  await go(`${base}/cham`);
  await ui.getByRole('button', { name: 'Dừng tải' }).click();
  await until('dừng', async () => !(await active()).loading, 2000);
});
await test('một tab bị sập không kéo theo ứng dụng', async () => {
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((c) => c.getURL().includes('/tim'))!.forcefullyCrashRenderer());
  await until('báo sập', async () => (await active()).error?.kind === 'crashed');
  await ui.getByRole('button', { name: 'Tải lại' }).last().click();
  await until('tải lại được', async () => { const t = await active(); return !t.error && t.title.startsWith('Kết quả'); });
});
await test('mở 15 tab rồi đóng hết không rò rỉ', async () => {
  const [tabs, count] = [(await state()).tabs.length, await contentsCount()];
  for (let i = 0; i < 15; i++) await ui.evaluate((u) => window.webcrm.navigate(u, true), `${base}/hai`);
  await until('15 tab', async () => (await state()).tabs.length === tabs + 15);
  await until('tải xong', async () => (await state()).tabs.every((t) => !t.loading));
  await shot('7-nhieu-tab');
  for (const t of (await state()).tabs.slice(tabs)) await ui.evaluate((id) => window.webcrm.tabCommand('close', id), t.id);
  await until('đã giải phóng', async () => (await contentsCount()) === count);
});
await test('cửa sổ thứ hai độc lập', async () => {
  await ui.evaluate(() => window.webcrm.command('new-window'));
  await until('hai cửa sổ', () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length === 2));
  const count = await contentsCount();
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().sort((a, b) => b.id - a.id)[0]!.close());
  await until('đóng cửa sổ hai', async () => (await contentsCount()) === count - 2);
});
await test('giao diện không báo lỗi', async () => assert.deepEqual(pageErrors, []));
let before: string[] = [];
await test('đóng cửa sổ cuối thì ứng dụng thoát', async () => {
  before = (await state()).tabs.map((t) => t.title);
  const exited = new Promise<number | null>((done) => app.process().once('exit', done));
  await ui.evaluate(() => void window.webcrm.command('close-window')).catch(() => undefined);
  const code = await Promise.race([exited, new Promise<string>((r) => setTimeout(() => r('chưa thoát'), 8000))]);
  if (process.platform !== 'darwin') assert.equal(code, 0);
});

await test('mở lại: khôi phục tab, lịch sử Back và công cụ tìm kiếm; tab nền chưa tải', async () => {
  const again = await launch();
  try {
    const ui2 = await until('giao diện', () => again.windows().find((w) => w.url().startsWith('webcrm://ui')));
    const read = () => ui2.evaluate(() => window.webcrm.getState());
    const s = await until('khôi phục', async () => { const s = await read(); return s.tabs.length === before.length && s.tabs.every((t) => !t.loading) ? s : null; });
    assert.deepEqual(s.tabs.map((t) => t.title), before);
    assert.equal(s.tabs.find((t) => t.id === s.activeTabId)!.canGoBack, keepsHistory);
    const urls = await again.evaluate(({ webContents }) => webContents.getAllWebContents().map((c) => c.getURL()));
    assert.equal(urls.filter((u) => u === '').length, before.length - 1, 'tab nền chưa tải');
    const engines = await ui2.evaluate(() => window.webcrm.engines.list());
    assert.equal(engines.engines.find((e) => e.id === engines.defaultId)?.name, 'Thử');
    assert.ok((await ui2.evaluate(() => window.webcrm.suggest('trang hai'))).some((x) => x.kind === 'history'));
    const other = s.tabs.find((t) => t.id !== s.activeTabId)!;
    await ui2.evaluate((id) => window.webcrm.tabCommand('activate', id), other.id);
    await until('đánh thức tab', async () => { const t = (await read()).tabs.find((x) => x.id === other.id)!; return !t.loading && t.title === other.title; });
  } finally {
    await again.close();
  }
});

console.log(`\n${passed} đạt, ${failed} lỗi. Ảnh: ${SHOTS}`);
if (failed) console.log(logs.join('').split('\n').filter((l) => !/dbus|gpu|vaapi/i.test(l)).slice(-20).join('\n'));
await app.close().catch(() => undefined);
server.close();
process.exit(failed ? 1 : 0);
