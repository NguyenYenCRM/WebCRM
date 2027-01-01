/** Nhóm tab, tìm tab, chia đôi, tab ngủ, chế độ đọc, chụp ảnh, video nổi, chia sẻ màn hình, đăng nhập HTTP, điền sẵn, tìm trong cài đặt. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-them-'));
const home = join(work, 'nha');
const chrome = join(home, { win32: 'AppData/Local/Google/Chrome/User Data', darwin: 'Library/Application Support/Google/Chrome' }[process.platform as string] ?? '.config/google-chrome', 'Default');
mkdirSync(chrome, { recursive: true });
writeFileSync(join(chrome, 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: { type: 'folder', name: 'x', children: [{ type: 'url', name: 'Từ Chrome', url: 'https://tu-chrome.vn/' }] } } }));

const PARAGRAPH = 'Tình yêu thì nhẫn nhục, hiền hậu, không ghen tương, không vênh vang, không tự đắc, và không bao giờ mất được. ';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PAGES: Record<string, string> = {
  '/a': '<title>Trang A</title><h1>A</h1>', '/b': '<title>Trang B</title><h1>B</h1>', '/c': '<title>Trang C</title><h1>C</h1><a href="/b" target="_blank" id="moi">mở</a>',
  '/go': '<title>Trang gõ</title><textarea id="o" style="width:300px;height:100px"></textarea>',
  '/bai': `<title>Bài đọc</title><nav>Menu Trang chủ Liên hệ</nav><article><h1>Bài ca đức mến</h1>${`<p>${PARAGRAPH.repeat(4)}</p>`.repeat(3)}<h2>Phần hai</h2><p>Có <b>chữ đậm</b> và <a href="/b">một liên kết</a>. ${PARAGRAPH.repeat(4)}</p><img src="/anh.png" width="400" height="200" alt="ảnh minh họa"><blockquote>${PARAGRAPH}</blockquote><ul><li>${PARAGRAPH}</li></ul></article><footer>Quảng cáo cuối trang</footer>`,
  '/dai': '<title>Trang dài</title><div style="height:5000px;background:linear-gradient(red,blue)"></div>',
  '/video': `<title>Có video</title><video id="v" width="320" height="200" muted autoplay></video><script>
    const c = document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d');
    setInterval(() => { x.fillStyle = '#' + Math.floor(Math.random() * 4095).toString(16).padStart(3, '0'); x.fillRect(0, 0, 320, 200); }, 50);
    v.srcObject = c.captureStream(); </script>`,
  '/hop': '<title>Phòng họp</title><button id="chia">chia sẻ</button>',
  '/don': `<title>Đặt hàng</title><form><p><label>Họ và tên <input name="f1"></label><p><label>Số điện thoại <input name="f2" type="tel"></label><p><input name="email">
    <p><label>Địa chỉ <input name="diaChi" ></label><p><select autocomplete="address-level1" name="tinh"><option value="">Chọn</option><option value="79">TP. Hồ Chí Minh</option><option value="77">Bà Rịa Vũng Tàu</option></select>
    <p><input name="username" placeholder="Tên đăng nhập"><input name="company" style="opacity:0"><input name="postcode" style="position:absolute;left:-999px"></form>`
};
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  if (pathname === '/anh.png') return void res.setHeader('content-type', 'image/png').end(PIXEL);
  if (pathname === '/khoa') {
    const ok = req.headers.authorization === `Basic ${Buffer.from('an:mở cửa').toString('base64')}`;
    if (!ok) return void res.writeHead(401, { 'www-authenticate': 'Basic realm="x", charset="UTF-8"', 'content-type': 'text/html; charset=utf-8' }).end('<title>Bị khóa</title>');
  }
  res.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><meta charset="utf-8">${PAGES[pathname] ?? '<title>Mở được</title>'}`);
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))), HOME: home, ...(process.platform === 'win32' ? { LOCALAPPDATA: join(home, 'AppData/Local') } : {}) } as Record<string, string>;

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
const titles = async () => (await state()).tabs.map((t) => t.title);
const tabOf = async (title: string) => (await state()).tabs.find((t) => t.title === title)!;
async function start(): Promise<void> {
  app = await _electron.launch({ args: ['.', `--user-data-dir=${join(work, 'du-lieu')}`, '--no-proxy-server'], env, colorScheme: null });
  ui = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
  ui.setDefaultTimeout(20_000);
  ui.on('pageerror', (e) => pageErrors.push(e.message));
  ui.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
  await until('sẵn sàng', async () => (await state()).tabs.length > 0);
  // Electron 32 không có getVisible nên ghi lại lệnh ẩn, hiện của từng trang.
  await app.evaluate(({ View }) => {
    const { getVisible, setVisible } = View.prototype;
    if (!getVisible) View.prototype.setVisible = function (shown) { Object.assign(this, { shown }); setVisible.call(this, shown); };
  });
  // Giữ menu của hệ điều hành lại để bấm bằng tên.
  await app.evaluate(({ Menu }) => { Menu.prototype.popup = function () { (globalThis as never as { menu: unknown }).menu = this; }; });
}
async function quit(): Promise<void> {
  const exited = new Promise((done) => app.process().once('exit', done));
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
  await exited;
}
/** Bấm một mục trong menu vừa mở; `path` đi qua các menu con. */
const choose = async (...path: string[]): Promise<void> => {
  await until(`menu ${path.join(' > ')}`, () => app.evaluate((_e, path) => {
    const holder = globalThis as never as { menu: Electron.Menu | null };
    let menu = holder.menu;
    for (const [i, label] of path.entries()) {
      const item = menu?.items.find((m) => m.label.startsWith(label));
      if (!item || !item.enabled) return false;
      if (i < path.length - 1) menu = item.submenu ?? null;
      else { holder.menu = null; item.click(); }
    }
    return true;
  }, path));
};
const tabMenu = async (title: string, ...path: string[]): Promise<void> => {
  const { id } = await tabOf(title);
  await ui.evaluate((id) => window.webcrm.tabCommand('show-menu', id), id);
  await choose(...path);
};
const open = async (path: string, newTab = true): Promise<void> => {
  await ui.evaluate(([u, n]) => window.webcrm.navigate(u as string, n as boolean), [base + path, newTab]);
  await until(path, async () => { const t = await active(); return t.url === base + path && !t.loading; });
};
const web = (path: string) => until(`trang ${path}`, () => app.windows().find((w) => w.url() === base + path));
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 500));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
const closeNotices = async (): Promise<void> => {
  for (const n of (await state()).notices) await ui.evaluate((id) => window.webcrm.dismissNotice(id), n.id);
};
const shownViews = () => app.evaluate(({ BaseWindow }) => (BaseWindow.getAllWindows()[0]!.contentView.children as (Electron.WebContentsView & { shown?: boolean })[])
  .filter((v) => v.webContents.getURL().startsWith('http') && (v.getVisible ? v.getVisible() : v.shown))
  .map((v) => ({ url: v.webContents.getURL(), ...v.getBounds() })).sort((a, b) => a.x - b.x));

let passed = 0;
let failed = 0;
async function test(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    passed++;
    console.log(`✓ ${name}`);
  } catch (error) {
    failed++;
    console.log(`✗ ${name}\n  ${error instanceof Error ? (error.stack ?? '').split('\n').slice(0, 9).join('\n  ') : String(error)}`);
    await shot(`loi-them-${failed}`).catch(() => undefined);
  }
}

await start();

await test('nhóm tab: tạo, đặt tên và màu, thêm tab, liên kết mở trong cùng nhóm', async () => {
  for (const p of ['/a', '/b', '/c']) await open(p);
  await tabMenu('Trang A', 'Thêm vào nhóm mới');
  const dialog = ui.getByRole('dialog', { name: 'Nhóm tab' });
  await dialog.getByLabel('Tên nhóm').fill('Kinh Thánh');
  await dialog.getByRole('radio', { name: 'Tím' }).click();
  await dialog.getByRole('button', { name: 'Xong' }).click();
  const group = await until('nhóm có tên', async () => { const [g] = (await state()).groups; return g?.name === 'Kinh Thánh' && g.color === 'violet' ? g : null; });
  await tabMenu('Trang C', 'Thêm vào nhóm', 'Kinh Thánh');
  assert.deepEqual(await titles(), ['Tab mới', 'Trang A', 'Trang C', 'Trang B'], 'các tab cùng nhóm đứng cạnh nhau');
  await (await web('/c')).click('#moi');
  await until('tab con', async () => (await state()).tabs.filter((t) => t.group === group.id).length === 3);
  await until('tải xong', async () => !(await active()).loading);
  await shot('70-nhom-tab');
  await ui.evaluate(async () => { const s = await window.webcrm.getState(); await window.webcrm.tabCommand('close', s.activeTabId!); });
  await until('đóng', async () => (await state()).tabs.length === 4);
});
await test('thu gọn nhóm: ẩn tab, chuyển sang tab ngoài nhóm; mở lại khi chọn tab bên trong', async () => {
  const chip = ui.getByRole('button', { name: /Nhóm Kinh Thánh, 2 tab/ });
  await ui.evaluate((id) => window.webcrm.tabCommand('activate', id), (await tabOf('Trang A')).id);
  await chip.click();
  await until('thu gọn', async () => (await state()).groups[0]!.collapsed && (await active()).title === 'Trang B');
  assert.equal(await ui.getByRole('tab').count(), 2);
  await ui.evaluate((id) => window.webcrm.tabCommand('activate', id), (await tabOf('Trang C')).id);
  await until('mở rộng', async () => !(await state()).groups[0]!.collapsed);
});
await test('kéo tab ra khỏi nhóm và vào giữa nhóm', async () => {
  const drag = async (title: string, to: string, side: number): Promise<void> => {
    const from = (await ui.getByRole('tab', { name: title, exact: true }).boundingBox())!;
    const target = (await ui.getByRole('tab', { name: to, exact: true }).boundingBox())!;
    await ui.mouse.move(from.x + 30, from.y + 10);
    await ui.mouse.down();
    await ui.mouse.move(target.x + target.width * side, from.y + 10, { steps: 12 });
    await ui.mouse.up();
  };
  await drag('Trang C', 'Trang B', 0.9);
  await until('ra khỏi nhóm', async () => (await tabOf('Trang C')).group === null);
  assert.deepEqual(await titles(), ['Tab mới', 'Trang A', 'Trang B', 'Trang C']);
  await tabMenu('Trang B', 'Thêm vào nhóm', 'Kinh Thánh');
  await drag('Trang C', 'Trang A', 0.9);
  await until('vào giữa nhóm', async () => (await tabOf('Trang C')).group !== null);
  assert.deepEqual(await titles(), ['Tab mới', 'Trang A', 'Trang C', 'Trang B']);
});
await test('tìm tab không cần dấu, chọn bằng Enter, mở lại tab vừa đóng', async () => {
  await ui.evaluate(async (id) => window.webcrm.tabCommand('close', id), (await tabOf('Trang B')).id);
  await until('đóng B', async () => (await state()).tabs.length === 3);
  await ui.evaluate(() => window.webcrm.command('show-main-menu'));
  await choose('Tìm tab');
  const dialog = ui.getByRole('dialog', { name: 'Tìm tab' });
  await dialog.getByRole('searchbox').fill('kinh thanh a');
  await shot('71-tim-tab');
  await dialog.getByRole('searchbox').press('Enter');
  await until('chuyển', async () => (await active()).title === 'Trang A');
  await ui.evaluate(() => window.webcrm.command('show-main-menu'));
  await choose('Tìm tab');
  await dialog.getByRole('button', { name: /^Trang B/ }).first().click();
  await until('mở lại B', async () => (await active()).url === `${base}/b`);
});
await test('chia đôi màn hình: hai trang cạnh nhau, bấm để chuyển, tab mới ở nửa kia, thôi chia', async () => {
  await ui.evaluate((id) => window.webcrm.tabCommand('activate', id), (await tabOf('Trang A')).id);
  await tabMenu('Trang C', 'Đặt cạnh tab đang mở');
  const [left, right] = await until('hai trang', async () => { const v = await shownViews(); return v.length === 2 ? v : null; });
  assert.ok(left!.url.endsWith('/a') && right!.url.endsWith('/c'));
  assert.equal(left!.width, right!.width);
  assert.equal(left!.x + left!.width + 4 <= right!.x, true);
  await app.evaluate(({ webContents }) => {
    const c = webContents.getAllWebContents().find((w) => w.getURL().endsWith('/c'))!;
    for (const type of ['mouseDown', 'mouseUp'] as const) c.sendInputEvent({ type, x: 200, y: 300, button: 'left', clickCount: 1 });
  });
  await until('chuyển nửa', async () => (await active()).title === 'Trang C');
  assert.equal((await shownViews()).length, 2);
  await shot('72-chia-doi');
  await ui.evaluate((id) => window.webcrm.tabCommand('activate', id), (await tabOf('Trang B')).id);
  await until('chỉ một trang', async () => (await shownViews()).length === 1);
  await ui.evaluate(() => window.webcrm.command('toggle-split'));
  await until('tab mới bên phải', async () => (await active()).page === 'newtab' && (await state()).split !== null);
  await shot('73-chia-doi-tab-moi');
  await ui.evaluate(() => window.webcrm.command('toggle-split'));
  await until('thôi chia', async () => (await state()).split === null);
  await ui.evaluate(async () => { const s = await window.webcrm.getState(); await window.webcrm.tabCommand('close', s.activeTabId!); });
});
await test('tab ngủ: bỏ trang khỏi bộ nhớ, giữ chỗ, mở lại thì tải; tab đang gõ dở không ngủ', async () => {
  const before = await tabOf('Trang A');
  await ui.evaluate((id) => window.webcrm.tabCommand('activate', id), (await tabOf('Trang C')).id);
  await tabMenu('Trang A', 'Cho tab ngủ');
  await until('đã ngủ', async () => (await tabOf('Trang A')).asleep);
  assert.equal((await tabOf('Trang A')).id, before.id);
  assert.equal((await tabOf('Trang A')).group, before.group);
  await until('trang bị bỏ', async () => !app.windows().some((w) => w.url() === `${base}/a`));
  await ui.evaluate((id) => window.webcrm.tabCommand('activate', id), before.id);
  await web('/a');
  assert.equal((await active()).asleep, false);
  await open('/go');
  await app.evaluate(({ webContents }) => {
    const c = webContents.getAllWebContents().find((w) => w.getURL().endsWith('/go'))!;
    void c.executeJavaScript('o.focus()').then(() => { c.sendInputEvent({ type: 'char', keyCode: 'x' }); });
  });
  await until('đã gõ', async () => (await web('/go')).evaluate(() => (document.querySelector('#o') as HTMLTextAreaElement).value === 'x'));
  await ui.evaluate((id) => window.webcrm.tabCommand('activate', id), before.id);
  await ui.evaluate((id) => window.webcrm.tabCommand('show-menu', id), (await tabOf('Trang gõ')).id);
  await until('mục bị khóa', () => app.evaluate(() => (globalThis as never as { menu: Electron.Menu }).menu.items.find((m) => m.label === 'Cho tab ngủ')?.enabled === false));
});
await test('chế độ đọc: chỉ còn bài viết, có ảnh, đổi cỡ chữ và nền, mở liên kết thì thoát', async () => {
  await open('/bai');
  await ui.getByRole('button', { name: 'Chế độ đọc' }).click();
  const article = ui.getByRole('article');
  await article.getByText('chữ đậm').waitFor();
  const text = await article.innerText();
  assert.ok(text.includes('Phần hai') && !text.includes('Liên hệ') && !text.includes('Quảng cáo'), text.slice(0, 300));
  assert.equal((await shownViews()).length, 0);
  // Cửa sổ thấp: ảnh ở xa chưa được tải, cuộn gần tới mới tải.
  const size = await app.evaluate(({ BaseWindow }) => { const w = BaseWindow.getAllWindows()[0]!; const old = w.getContentSize(); w.setContentSize(old[0]!, 450); return old; });
  await ui.getByRole('button', { name: 'Thoát chế độ đọc' }).click();
  await ui.getByRole('button', { name: 'Chế độ đọc', exact: true }).click();
  await article.getByText('chữ đậm').waitFor();
  const image = article.getByRole('img', { name: 'ảnh minh họa' });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await image.count(), 0);
  await article.getByRole('heading', { name: 'Phần hai' }).evaluate((e) => e.scrollIntoView());
  await image.waitFor({ state: 'attached' });
  await app.evaluate(({ BaseWindow }, [w, h]) => BaseWindow.getAllWindows()[0]!.setContentSize(w!, h!), size);
  await ui.getByRole('button', { name: 'Chữ lớn hơn' }).click();
  await until('cỡ chữ', () => ui.getByRole('main').evaluate((e) => getComputedStyle(e).fontSize === '24px'));
  await ui.getByLabel('Màu nền').selectOption('sepia');
  await shot('74-che-do-doc');
  await article.getByRole('link', { name: 'một liên kết' }).click();
  await until('mở liên kết', async () => { const t = await active(); return t.url === `${base}/b` && !t.reader; });
  await open('/a', false);
  await ui.getByRole('button', { name: 'Chế độ đọc' }).click();
  await ui.getByText('không có bài viết nào để đọc').waitFor();
  await closeNotices();
});
await test('đọc to: đọc lần lượt từng đoạn, tạm dừng, đọc tiếp', async () => {
  await open('/bai', false);
  // Máy thử không có giọng đọc nên thay bằng giọng giả.
  await ui.evaluate(() => {
    const said: string[] = [];
    Object.assign(globalThis, { said });
    speechSynthesis.getVoices = () => [{ lang: 'vi-VN', localService: true, default: true, name: 'giả', voiceURI: 'x' } as SpeechSynthesisVoice];
    globalThis.SpeechSynthesisUtterance = class { onend: (() => void) | null = null; text: string; constructor(text: string) { this.text = text; } } as never;
    speechSynthesis.cancel = () => undefined;
    speechSynthesis.speak = (u) => { said.push(u.text); setTimeout(() => u.onend?.({} as never), 60); };
  });
  await ui.evaluate(() => window.webcrm.command('toggle-reader'));
  await ui.getByRole('button', { name: 'Đọc to' }).click();
  const said = () => ui.evaluate(() => (globalThis as never as { said: string[] }).said);
  // macOS báo lại danh sách giọng bất cứ lúc nào: câu đang đọc không được đọc lại.
  await ui.evaluate(() => speechSynthesis.dispatchEvent(new Event('voiceschanged')));
  await until('đọc ba câu', async () => (await said()).length >= 3);
  await ui.getByRole('button', { name: 'Tạm dừng đọc' }).click();
  const [first, second] = await said();
  assert.equal(first, 'Bài đọc');
  assert.match(second!, /^(Bài ca đức mến|Tình yêu thì nhẫn nhục)/);
  const count = (await said()).length;
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await said()).length, count);
  await ui.getByRole('button', { name: 'Đọc tiếp' }).click();
  await until('đọc tiếp', async () => (await said()).length > count);
  await ui.getByRole('button', { name: 'Thoát chế độ đọc' }).click();
});
await test('chụp ảnh: cả trang dài, phần đang xem, sao chép', async () => {
  await open('/dai');
  const file = join(work, 'chup.png');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as never; }, file);
  const size = () => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)] as const; };
  await ui.evaluate(() => window.webcrm.command('screenshot-whole'));
  await ui.getByText('Đã lưu ảnh chụp vào').waitFor();
  assert.ok(size()[1] >= 5000, `cao ${size()[1]}`);
  await closeNotices();
  await ui.evaluate(() => window.webcrm.command('screenshot-visible'));
  await ui.getByText('Đã lưu ảnh chụp vào').waitFor();
  assert.ok(size()[1] < 1000, `cao ${size()[1]}`);
  await closeNotices();
  await ui.evaluate(() => window.webcrm.command('screenshot-copy'));
  await ui.getByText('Đã sao chép ảnh chụp').waitFor();
  await closeNotices();
});
await test('đưa video ra cửa sổ nổi rồi trả về; trang không có video thì báo', async () => {
  await ui.evaluate(() => window.webcrm.command('toggle-pip'));
  await ui.getByText('Không thấy video nào').waitFor();
  await closeNotices();
  await open('/video');
  const page = await web('/video');
  await until('video chạy', () => page.evaluate(() => (document.querySelector('video')!.readyState > 1)));
  await ui.evaluate(() => window.webcrm.command('toggle-pip'));
  await until('cửa sổ nổi', () => page.evaluate(() => document.pictureInPictureElement !== null));
  await ui.evaluate(() => window.webcrm.command('toggle-pip'));
  await until('trả về', () => page.evaluate(() => document.pictureInPictureElement === null));
});
// macOS đòi người dùng cấp quyền ghi màn hình trong Cài đặt hệ thống, máy của GitHub không làm được.
if (process.platform !== 'darwin') await test('chia sẻ màn hình: hỏi, từ chối, rồi chọn màn hình', async () => {
  await open('/hop');
  const page = await web('/hop');
  const ask = () => page.evaluate(() => {
    const w = window as never as { kq: string };
    w.kq = '';
    document.querySelector('button')!.onclick = () => void navigator.mediaDevices.getDisplayMedia({ video: true }).then((s) => { w.kq = `được ${s.getVideoTracks().length}`; }, (e: Error) => { w.kq = e.name; });
  }).then(() => page.click('#chia'));
  const result = () => page.evaluate(() => (window as never as { kq: string }).kq);
  await ask();
  const dialog = ui.getByRole('dialog', { name: 'Chia sẻ màn hình' });
  // Màn hình ảo không có trình quản lý cửa sổ nên việc liệt kê cửa sổ chờ hết giờ.
  await dialog.waitFor({ timeout: 10_000 });
  await shot('75-chia-se-man-hinh');
  await dialog.getByRole('button', { name: 'Không chia sẻ' }).click();
  await until('từ chối', async () => /Error/.test(await result()));
  await ask();
  await dialog.waitFor({ timeout: 10_000 });
  await dialog.getByRole('radiogroup', { name: 'Cả màn hình' }).getByRole('radio').first().click();
  await dialog.getByRole('button', { name: 'Chia sẻ', exact: true }).click();
  await until('được xem', async () => (await result()) === 'được 1');
});
await test('website đòi đăng nhập: cảnh báo không mã hóa, hủy, rồi vào được', async () => {
  const go = () => ui.evaluate((u) => window.webcrm.navigate(u), `${base}/khoa`);
  await open('/a');
  await go();
  const dialog = ui.getByRole('dialog', { name: 'Đăng nhập' });
  await dialog.getByText('không được mã hóa').waitFor();
  await dialog.getByRole('button', { name: 'Hủy' }).click();
  await until('trang 401', async () => (await active()).title === 'Bị khóa');
  await go();
  await dialog.getByLabel('Tên đăng nhập').fill('an');
  await dialog.getByLabel('Mật khẩu').fill('mở cửa');
  await dialog.getByRole('button', { name: 'Đăng nhập' }).click();
  await until('vào được', async () => (await active()).title === 'Mở được');
});
await test('thông tin điền sẵn: lưu trong cài đặt, điền cả biểu mẫu, không điền ô ẩn và ô tên đăng nhập', async () => {
  await ui.evaluate(() => window.webcrm.command('open-settings'));
  await ui.getByRole('navigation', { name: 'Nhóm cài đặt' }).getByRole('button', { name: 'Thông tin điền sẵn' }).click();
  await ui.getByRole('button', { name: 'Thêm', exact: true }).click();
  const dialog = ui.getByRole('dialog', { name: 'Thêm thông tin' });
  for (const [label, value] of [['Họ và tên', 'Nguyễn Văn An'], ['Điện thoại', '0900000000'], ['Email', 'an@example.com'], ['Cơ quan, tổ chức', 'Giáo xứ'], ['Số nhà, đường', '1 Lê Lợi'], ['Tỉnh, thành phố', 'Bà Rịa Vũng Tàu'], ['Mã bưu chính', '78000']]) await dialog.getByLabel(label!).fill(value!);
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await ui.getByText('0900000000, an@example.com').waitFor();
  await shot('76-thong-tin-dien-san');
  await open('/don');
  const page = await web('/don');
  await page.click('input[name=f1]', { button: 'right' });
  await choose('Điền thông tin của tôi', 'Nguyễn Văn An', 'Điền cả biểu mẫu');
  const values = () => page.evaluate(() => Object.fromEntries(new FormData(document.querySelector('form')!)));
  await until('đã điền', async () => (await values())['f1'] === 'Nguyễn Văn An');
  assert.deepEqual(await values(), { f1: 'Nguyễn Văn An', f2: '0900000000', email: 'an@example.com', diaChi: '1 Lê Lợi', tinh: '77', username: '', company: '', postcode: '' });
});
await test('tìm trong cài đặt không cần dấu; chuyển dấu trang từ Chrome', async () => {
  await ui.evaluate(() => window.webcrm.command('open-settings'));
  const box = ui.getByRole('searchbox', { name: 'Tìm trong cài đặt' });
  await box.fill('di ngu');
  await ui.getByText('Cho tab lâu không xem đi ngủ').waitFor();
  assert.equal(await ui.getByText('Màu nhấn').isVisible(), false);
  assert.equal(await ui.getByText('Không có cài đặt nào khớp').isVisible(), false);
  await shot('77-tim-cai-dat');
  await box.fill('qwxz');
  await ui.getByText('Không có cài đặt nào khớp').waitFor();
  await box.fill('');
  await ui.getByRole('navigation', { name: 'Nhóm cài đặt' }).getByRole('button', { name: 'Chung' }).click();
  await ui.getByRole('button', { name: 'Nhập', exact: true }).click();
  await ui.getByText('Đã nhập 1 dấu trang').waitFor();
  await ui.getByRole('toolbar', { name: 'Thanh dấu trang' }).getByText('Từ Chrome').waitFor();
});
await test('đặt lại cài đặt: hỏi trước, trả về mặc định, giữ dấu trang và thông tin điền sẵn', async () => {
  await ui.evaluate(() => window.webcrm.settings.set('appearance.accent', 'rose'));
  const answer = (response: number) => app.evaluate(({ dialog }, response) => { dialog.showMessageBox = (async () => ({ response })) as never; }, response);
  await answer(1);
  assert.equal(await ui.evaluate(() => window.webcrm.tools.resetSettings()), false);
  assert.equal((await state()).prefs['appearance.accent'], 'rose');
  await answer(0);
  assert.equal(await ui.evaluate(() => window.webcrm.tools.resetSettings()), true);
  await until('mặc định', async () => { const { prefs } = await state(); return prefs['appearance.accent'] === 'blue' && prefs['reader.size'] === '20'; });
  assert.equal((await ui.evaluate(() => window.webcrm.tools.people())).length, 1);
});
await test('ứng dụng khác mở liên kết: vào tab mới của cửa sổ đang có', async () => {
  const count = (await state()).tabs.length;
  await app.evaluate(({ app }, url) => { app.emit('second-instance', {}, ['webcrm', url]); }, `${base}/c`);
  await until('tab mới', async () => (await state()).tabs.length === count + 1 && (await active()).url === `${base}/c`);
});
await test('mở lại ứng dụng: nhóm tab còn nguyên tên, màu và các tab', async () => {
  await new Promise((r) => setTimeout(r, 1000));
  const before = await state();
  const members = before.tabs.filter((t) => t.group).length;
  assert.ok(members > 0);
  await quit();
  await start();
  const after = await state();
  assert.deepEqual(after.groups, before.groups);
  assert.equal(after.tabs.filter((t) => t.group).length, members);
});
await test('sao lưu, xuất lịch sử, rồi khôi phục: dữ liệu lúc sao lưu trở lại và có lời báo', async () => {
  const save = (file: string) => app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as never; }, file);
  const pick = (file: string) => app.evaluate(({ app, dialog }, file) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never;
    dialog.showMessageBox = (async () => ({ response: 0 })) as never;
    app.relaunch = () => undefined;
  }, file);
  const names = async () => JSON.stringify(await ui.evaluate(() => window.webcrm.bookmarks.tree()));
  await save(join(work, 'lich-su.csv'));
  await ui.evaluate(() => window.webcrm.backup.exportHistory());
  assert.match(readFileSync(join(work, 'lich-su.csv'), 'utf8'), /"Trang A"/);
  await ui.evaluate(() => window.webcrm.command('open-settings'));
  await ui.getByRole('navigation', { name: 'Nhóm cài đặt' }).getByRole('button', { name: 'Hệ thống và hiệu năng' }).click();
  const file = join(work, 'sao-luu.webcrm');
  await save(file);
  await ui.getByRole('button', { name: 'Sao lưu: Sao lưu…' }).click();
  await ui.getByText('Đã sao lưu vào').waitFor();
  await ui.screenshot({ path: join(SHOTS, 'sao-luu.png') });
  await ui.evaluate(() => window.webcrm.bookmarks.tree().then(([bar]) => window.webcrm.bookmarks.addPage({ title: 'Thêm sau khi sao lưu', url: 'https://sau.vn/' }, bar!.id)));
  assert.match(await names(), /Thêm sau khi sao lưu/);
  const bad = join(work, 'la.webcrm');
  writeFileSync(bad, 'không phải bản sao lưu '.repeat(100));
  await pick(bad);
  await ui.getByRole('button', { name: 'Khôi phục: Chọn bản sao lưu…' }).click();
  await ui.getByText('File cơ sở dữ liệu bị hỏng.').waitFor();
  await pick(file);
  const exited = new Promise((done) => app.process().once('exit', done));
  await ui.evaluate(() => void window.webcrm.backup.restore());
  await exited;
  await start();
  await ui.getByText('Đã khôi phục dữ liệu từ bản sao lưu').waitFor();
  assert.doesNotMatch(await names(), /Thêm sau khi sao lưu/);
  assert.match(await names(), /Từ Chrome/);
});
await test('giao diện không ghi lỗi nào', async () => { assert.deepEqual(pageErrors, []); });

await quit();
server.close();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${failed} hỏng`);
process.exit(failed ? 1 : 0);
