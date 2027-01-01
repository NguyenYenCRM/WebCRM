/** Giai đoạn 4 trên ứng dụng thật: hồ sơ, cửa sổ riêng tư, quyền website, xóa dữ liệu. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-priv-'));
const userData = join(work, 'du-lieu');

/** Cookie mà máy chủ nhận được ở lần mở gần nhất của mỗi trang. */
const cookies = new Map<string, string>();
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  cookies.set(pathname, req.headers.cookie ?? '');
  if (pathname === '/file.txt') return void res.writeHead(200, { 'content-disposition': 'attachment' }).end('xin chào');
  if (pathname === '/dang-nhap') res.setHeader('set-cookie', 'phien=bi-mat; Max-Age=86400; Path=/');
  const frame = pathname === '/khung' ? `<iframe src="http://localhost:${port()}/con"></iframe>` : '';
  res.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><title>${pathname.slice(1)}</title><h1>${pathname}</h1>${frame}`);
});
const port = (): number => (server.address() as AddressInfo).port;
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${port()}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;

let app!: ElectronApplication;
const pageErrors: string[] = [];
const watched = new WeakSet<Page>();
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(probe).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const state = (ui: Page) => ui.evaluate(() => window.webcrm.getState());
/** Tìm giao diện của cửa sổ theo tên hồ sơ và chế độ riêng tư. */
const uiOf = (profile: string, isPrivate = false): Promise<Page> => until(`cửa sổ ${profile}`, async () => {
  for (const page of app.windows().filter((w) => w.url().startsWith('webcrm://ui'))) {
    const s = await state(page).catch(() => null);
    if (s?.profile.name !== profile || s.isPrivate !== isPrivate || s.tabs.length === 0) continue;
    if (!watched.has(page)) {
      watched.add(page);
      page.setDefaultTimeout(20_000);
      page.on('pageerror', (e) => pageErrors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
    }
    return page;
  }
  return null;
});
async function start(): Promise<void> {
  app = await _electron.launch({
    args: ['.', `--user-data-dir=${userData}`, '--no-proxy-server', '--use-fake-device-for-media-stream'], env, colorScheme: null
  });
}
const active = async (ui: Page) => { const s = await state(ui); return s.tabs.find((t) => t.id === s.activeTabId)!; };
const visit = async (ui: Page, path: string, host = base): Promise<void> => {
  await ui.evaluate((u) => window.webcrm.navigate(u), host + path);
  await until(path, async () => { const t = await active(ui); return t.url === host + path && t.title === path.slice(1) && !t.loading; });
};
/** Chạy mã trong trang web của cửa sổ, như chính website chạy. */
const inPage = async <T,>(ui: Page, code: string): Promise<T> => {
  const { url } = await active(ui);
  const page = await until('trang', () => app.windows().find((w) => w.url() === url));
  return page.evaluate(code) as Promise<T>;
};
const mod = process.platform === 'darwin' ? 'meta' : 'control';
const press = (keyCode: string, modifiers: string[]) => app.evaluate(({ webContents }, { keyCode, modifiers }) => {
  const target = webContents.getFocusedWebContents() ?? webContents.getAllWebContents()[0]!;
  for (const type of ['keyDown', 'keyUp'] as const) target.sendInputEvent({ type, keyCode, modifiers: modifiers as never });
}, { keyCode, modifiers });
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 400));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
const autoConfirm = () => app.evaluate(({ dialog }) => {
  dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as never;
});
/** Bấm một mục trong menu gốc kế tiếp mà ứng dụng mở ra. */
const pickFromNextMenu = (label: string) => app.evaluate(({ Menu }, wanted) => {
  const original = Menu.prototype.popup;
  Menu.prototype.popup = function () {
    Menu.prototype.popup = original;
    this.items.find((i) => i.label.startsWith(wanted))!.click();
  };
}, label);
const history = async (ui: Page) => (await ui.evaluate(() => window.webcrm.history.list({ text: '', limit: 100 }))).map((h) => new URL(h.url).pathname);
const bookmarks = async (ui: Page) => (await ui.evaluate(() => window.webcrm.bookmarks.tree()))[0]!.children.map((n) => n.title);
const prompt = (ui: Page) => ui.getByRole('alertdialog', { name: 'Yêu cầu quyền' });
const CAMERA = `navigator.mediaDevices.getUserMedia({video:true}).then(s => (s.getTracks().forEach(t => t.stop()), 'ok'), e => e.name)`;
const windowCount = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length);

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
    await shot(`loi-rt-${failed}`).catch(() => undefined);
  }
}

await start();
await autoConfirm();
const FIRST = await until('hồ sơ đầu tiên', async () => {
  const page = app.windows().find((w) => w.url().startsWith('webcrm://ui'));
  return page && (await state(page)).profile.name;
});
let home = await uiOf(FIRST);
let office!: Page;

await test('tạo hồ sơ từ nút hồ sơ; cửa sổ của hồ sơ mới mở ra', async () => {
  await visit(home, '/dang-nhap');
  await home.evaluate(() => window.webcrm.bookmarks.addCurrent());
  await pickFromNextMenu('Quản lý hồ sơ');
  await home.getByRole('button', { name: `Hồ sơ: ${FIRST}` }).click();
  const dialog = home.getByRole('dialog', { name: 'Hồ sơ' });
  await dialog.getByLabel('Tên hồ sơ').fill('Công việc');
  await dialog.getByTitle('Cặp công việc').click();
  await shot('15-ho-so');
  await dialog.getByRole('button', { name: 'Tạo và mở' }).click();
  office = await uiOf('Công việc');
  assert.equal((await state(office)).profile.avatar, 'briefcase');
});
await test('hai hồ sơ không dùng chung cookie, dấu trang, lịch sử', async () => {
  await visit(home, '/xem');
  assert.equal(cookies.get('/xem'), 'phien=bi-mat', 'hồ sơ đầu vẫn đăng nhập');
  await visit(office, '/viec');
  assert.equal(cookies.get('/viec'), '', 'hồ sơ mới không có cookie');
  assert.deepEqual(await history(office), ['/viec']);
  assert.ok(!(await history(home)).includes('/viec'));
  assert.deepEqual(await bookmarks(home), ['dang-nhap']);
  assert.deepEqual(await bookmarks(office), []);
});
await test('sửa tên và ảnh đại diện; tên trống bị từ chối', async () => {
  await pickFromNextMenu('Quản lý hồ sơ');
  await office.getByRole('button', { name: 'Hồ sơ: Công việc' }).click();
  const dialog = office.getByRole('dialog', { name: 'Hồ sơ' });
  await dialog.getByRole('button', { name: 'Sửa Công việc' }).click();
  await dialog.getByLabel('Tên hồ sơ').fill('  ');
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await dialog.getByRole('alert').waitFor();
  await dialog.getByLabel('Tên hồ sơ').fill('Giáo xứ');
  await dialog.getByTitle('Nhà thờ').click();
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await office.getByRole('button', { name: 'Hồ sơ: Giáo xứ' }).waitFor();
  await dialog.getByRole('button', { name: 'Đóng' }).click();
});

let hidden!: Page;
await test('Ctrl+Shift+N mở cửa sổ riêng tư với giao diện riêng', async () => {
  await press('n', [mod, 'shift']);
  hidden = await until('cửa sổ riêng tư', async () => {
    for (const name of [FIRST, 'Giáo xứ']) for (const page of app.windows().filter((w) => w.url().startsWith('webcrm://ui'))) {
      const s = await state(page);
      if (s.isPrivate && s.profile.name === name && s.tabs.length) return page;
    }
    return null;
  });
  hidden.setDefaultTimeout(20_000);
  await until('giao diện riêng tư', () => hidden.evaluate(() => document.documentElement.hasAttribute('data-private')));
  await hidden.getByText('Riêng tư', { exact: true }).waitFor();
  assert.equal(await hidden.getByRole('button', { name: 'Đồng bộ dấu trang' }).count(), 0);
  await hidden.getByRole('heading', { name: 'Cửa sổ riêng tư', exact: true }).waitFor();
  await shot('16-rieng-tu');
});
await test('cửa sổ riêng tư: không thấy cookie của hồ sơ, không ghi lịch sử, partition không ghi ra đĩa', async () => {
  await visit(hidden, '/xem');
  assert.equal(cookies.get('/xem'), '');
  await visit(hidden, '/dang-nhap');
  await visit(hidden, '/bi-mat');
  await visit(hidden, '/dau-vet-rieng');
  assert.equal(cookies.get('/bi-mat'), 'phien=bi-mat', 'cookie có tác dụng trong phiên');
  for (const ui of [home, office]) assert.ok(!(await history(ui)).includes('/bi-mat'));
  assert.ok(!readdirSync(join(userData, 'Partitions')).some((n) => n.startsWith('incognito')));
  await hidden.evaluate(() => window.webcrm.command('focus-page'));
  await press('h', process.platform === 'darwin' ? ['meta', 'shift'] : ['control']);
  await hidden.getByText('Cửa sổ riêng tư không ghi lịch sử').waitFor();
});
await test('Ctrl+N trong cửa sổ riêng tư mở cửa sổ thường; các cửa sổ riêng tư dùng chung một phiên', async () => {
  const before = await windowCount();
  await hidden.evaluate(() => window.webcrm.command('new-window'));
  await until('thêm cửa sổ', async () => (await windowCount()) === before + 1);
  const count = async (): Promise<number> => (await Promise.all(
    app.windows().filter((w) => w.url().startsWith('webcrm://ui')).map((w) => state(w).catch(() => null))
  )).filter((s) => s?.isPrivate).length;
  assert.equal(await count(), 1);
  await hidden.evaluate(() => window.webcrm.command('new-private-window'));
  await until('hai cửa sổ riêng tư', async () => (await count()) === 2);
});
await test('đóng mọi cửa sổ riêng tư thì cookie mất; phiên mới bắt đầu trống', async () => {
  const pages = app.windows().filter((w) => w.url().startsWith('webcrm://ui'));
  for (const page of pages) if ((await state(page)).isPrivate) await page.evaluate(() => window.webcrm.command('close-window')).catch(() => undefined);
  await until('đóng hết', async () => {
    const all = await Promise.all(app.windows().filter((w) => w.url().startsWith('webcrm://ui')).map((w) => state(w)));
    return all.every((s) => !s.isPrivate);
  });
  await home.evaluate(() => window.webcrm.command('new-private-window'));
  hidden = await uiOf(FIRST, true);
  await visit(hidden, '/lan-hai');
  assert.equal(cookies.get('/lan-hai'), '');
  await hidden.evaluate(() => window.webcrm.command('close-window')).catch(() => undefined);
});

await test('camera: hỏi trước, "Để sau" từ chối một lần rồi hỏi lại', async () => {
  await visit(home, '/xem');
  const first = inPage<string>(home, CAMERA);
  await prompt(home).getByText('muốn dùng camera').waitFor();
  await home.evaluate(() => window.webcrm.command('focus-page'));
  await shot('17-hoi-quyen');
  await prompt(home).getByRole('button', { name: 'Để sau, lần tới hỏi lại' }).click();
  assert.equal(await first, 'NotAllowedError');
  const second = inPage<string>(home, CAMERA);
  await prompt(home).getByRole('button', { name: 'Cho phép' }).click();
  assert.equal(await second, 'ok');
  assert.equal(await inPage(home, CAMERA), 'ok', 'lần sau không hỏi nữa');
  assert.equal(await prompt(home).count(), 0);
});
await test('quyền chỉ có tác dụng với đúng website và đúng hồ sơ', async () => {
  await visit(home, '/xem', `http://localhost:${port()}`);
  const other = inPage<string>(home, CAMERA);
  await prompt(home).getByText(`localhost:${port()}`).waitFor();
  await prompt(home).getByRole('button', { name: 'Chặn' }).click();
  assert.equal(await other, 'NotAllowedError');
  assert.equal(await inPage(home, CAMERA), 'NotAllowedError', 'đã chặn thì không hỏi lại');
  assert.equal(await prompt(home).count(), 0);
  await visit(office, '/viec');
  const elsewhere = inPage<string>(office, CAMERA);
  await prompt(office).getByRole('button', { name: 'Chặn' }).click();
  assert.equal(await elsewhere, 'NotAllowedError');
});
await test('camera kèm micrô, vị trí, thông báo đều phải hỏi', async () => {
  await visit(home, '/xem');
  const both = inPage<string>(home, CAMERA.replace('video:true', 'video:true,audio:true'));
  await prompt(home).getByText('muốn dùng micrô').waitFor(); // Camera đã được phép nên chỉ hỏi micrô.
  await prompt(home).getByRole('button', { name: 'Cho phép' }).click();
  assert.equal(await both, 'ok');
  const place = inPage<string>(home, `new Promise(r => navigator.geolocation.getCurrentPosition(() => r('ok'), e => r(e.code)))`);
  await prompt(home).getByText('muốn biết vị trí của bạn').waitFor();
  await prompt(home).getByRole('button', { name: 'Chặn' }).click();
  assert.equal(await place, 1, 'PERMISSION_DENIED');
  const notice = inPage<string>(home, 'Notification.requestPermission()');
  await prompt(home).getByText('muốn gửi thông báo').waitFor();
  await prompt(home).getByRole('button', { name: 'Cho phép' }).click();
  assert.equal(await notice, 'granted');
});
await test('trang rời đi hoặc tab đóng thì câu hỏi cũng biến mất', async () => {
  await visit(home, '/xem');
  void inPage(home, 'navigator.clipboard.readText().catch(() => 0)').catch(() => undefined);
  await prompt(home).getByText('đọc nội dung bạn đã sao chép').waitFor();
  await visit(home, '/khac');
  assert.equal((await state(home)).permissionPrompt, null);
  await home.evaluate((u) => window.webcrm.navigate(u, true), `${base}/tam`);
  await until('tab mới', async () => (await active(home)).title === 'tam');
  void inPage(home, 'navigator.clipboard.readText().catch(() => 0)').catch(() => undefined);
  await prompt(home).waitFor();
  await home.evaluate(async () => { const s = await window.webcrm.getState(); await window.webcrm.tabCommand('close', s.activeTabId!); });
  await until('hết hỏi', async () => (await state(home)).permissionPrompt === null);
});
await test('khung nhúng của website khác không mượn được quyền của trang', async () => {
  await visit(home, '/khung');
  const page = await until('trang', () => app.windows().find((w) => w.url() === `${base}/khung`));
  const frame = await until('khung', () => page.frames().find((f) => f.url().endsWith('/con')));
  assert.equal(await frame.evaluate(CAMERA), 'NotAllowedError');
  assert.notEqual(await frame.evaluate(() => Notification.permission), 'granted');
  assert.equal(await prompt(home).count(), 0);
});
await test('ổ khóa: xem và đổi quyền; hộp thoại liệt kê quyền của mọi website', async () => {
  await visit(home, '/xem');
  await home.getByRole('button', { name: 'Kết nối không được mã hóa' }).click();
  const info = home.getByRole('dialog', { name: 'Thông tin trang web' });
  const camera = info.getByLabel(/Quyền Camera/);
  await until('đã nạp', async () => (await camera.inputValue()) === 'allow');
  await shot('18-thong-tin-trang');
  await camera.selectOption('deny');
  await home.keyboard.press('Escape');
  await info.waitFor({ state: 'detached' });
  assert.equal(await inPage(home, CAMERA), 'NotAllowedError');
  await home.getByRole('button', { name: 'Cài đặt', exact: true }).click();
  await home.getByRole('button', { name: 'Riêng tư và bảo mật' }).click();
  const all = home.getByRole('main');
  await all.getByRole('heading', { name: `localhost:${port()}` }).waitFor();
  await all.getByLabel(/Quyền Camera của 127/).selectOption('ask');
  await press('w', [mod]);
  await until('đóng cài đặt', async () => (await active(home)).url === `${base}/xem`);
  const again = inPage<string>(home, CAMERA);
  await prompt(home).getByRole('button', { name: 'Cho phép' }).click();
  assert.equal(await again, 'ok');
});
await test('cửa sổ bật lên: mặc định bị chặn, cho phép theo website thì mở được', async () => {
  const before = (await state(home)).tabs.length;
  await inPage(home, `setTimeout(() => open('/bat-len'), 0), 0`);
  await home.getByText('Đã chặn một cửa sổ bật lên').waitFor();
  await home.evaluate((o) => window.webcrm.permissions.set(o, 'popups', 'allow'), base);
  await new Promise((r) => setTimeout(r, 100));
  await inPage(home, `setTimeout(() => open('/bat-len'), 0), 0`);
  await until('tab bật lên', async () => (await state(home)).tabs.length === before + 1);
});
await test('đóng ứng dụng rồi mở lại: đúng hồ sơ dùng sau cùng, quyền và đăng nhập còn nguyên', async () => {
  await office.evaluate((id) => window.webcrm.profiles.open(id), (await state(home)).profile.id);
  await new Promise((r) => setTimeout(r, 300));
  await visit(home, '/xem');
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
  await new Promise((r) => setTimeout(r, 1500));
  const traces = (readdirSync(userData, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).filter((f) => readFileSync(f).includes('dau-vet-rieng'));
  assert.deepEqual(traces, [], 'trang mở trong cửa sổ riêng tư không để lại gì trong thư mục dữ liệu');
  await start();
  await autoConfirm();
  home = await uiOf(FIRST);
  await visit(home, '/con-khong');
  assert.equal(cookies.get('/con-khong'), 'phien=bi-mat');
  assert.equal(await inPage(home, CAMERA), 'ok');
});
await test('xóa dữ liệu duyệt web: lịch sử, cookie, bộ nhớ đệm và quyền', async () => {
  await visit(home, '/xem');
  await press('Delete', [mod, 'shift']);
  const dialog = home.getByRole('dialog', { name: 'Xóa dữ liệu duyệt web' });
  await dialog.getByLabel('Quyền của website').check();
  await shot('19-xoa-du-lieu');
  await dialog.getByRole('button', { name: 'Xóa dữ liệu' }).click();
  await dialog.getByText('Đã xóa xong').waitFor();
  assert.deepEqual(await history(home), []);
  assert.deepEqual(await home.evaluate(() => window.webcrm.permissions.list()), []);
  assert.equal((await active(home)).canGoBack, false, 'nút Back cũng quên');
  assert.equal((await state(home)).canRestoreTab, false);
  assert.deepEqual(await bookmarks(home), ['dang-nhap'], 'dấu trang không bị đụng tới');
  await dialog.getByRole('button', { name: 'Đóng' }).click();
  await visit(home, '/sau-khi-xoa');
  assert.equal(cookies.get('/sau-khi-xoa'), '');
});
await test('xóa cookie của riêng một website', async () => {
  await visit(home, '/dang-nhap');
  await visit(home, '/xem');
  assert.equal(cookies.get('/xem'), 'phien=bi-mat');
  await home.getByRole('button', { name: 'Kết nối không được mã hóa' }).click();
  await home.getByRole('button', { name: 'Xóa cookie và dữ liệu' }).click();
  await until('tải lại không có cookie', () => cookies.get('/xem') === '');
});
await test('xóa hồ sơ: đóng cửa sổ của nó, xóa dữ liệu, không xóa được hồ sơ cuối cùng', async () => {
  const list = () => home.evaluate(() => window.webcrm.profiles.list());
  const target = (await list()).find((p) => p.name === 'Giáo xứ')!;
  await home.evaluate((id) => window.webcrm.profiles.open(id), target.id);
  office = await uiOf('Giáo xứ');
  await visit(office, '/dang-nhap');
  await home.evaluate((id) => window.webcrm.profiles.remove(id), target.id);
  await until('một cửa sổ', async () => (await windowCount()) === 1);
  assert.deepEqual((await list()).map((p) => p.name), [FIRST]);
  const last = (await list())[0]!.id;
  await assert.rejects(home.evaluate((id) => window.webcrm.profiles.remove(id), last));
  assert.equal(await windowCount(), 1, 'cửa sổ còn nguyên khi việc xóa bị từ chối');
  await visit(home, '/van-chay');
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
  await new Promise((r) => setTimeout(r, 1500));
  await start();
  home = await uiOf(FIRST);
  assert.ok(!existsSync(join(userData, 'Partitions', `profile-${target.id}`)), 'thư mục của hồ sơ đã bị xóa khỏi đĩa');
  assert.ok(!readFileSync(join(userData, 'webcrm.db')).includes('Giáo xứ'));
});
await test('IPC từ chối dữ liệu sai; website không có API nội bộ', async () => {
  const calls = [
    `profiles.create('', 'user')`, `profiles.create('x', '../../a')`, `profiles.open('khong-co')`, `profiles.update('khong-co', 'x', 'user')`,
    `permissions.set('file:///etc', 'camera', 'allow')`, `permissions.set('${base}', 'openExternal', 'allow')`, `permissions.set('${base}', 'camera', 'yes')`,
    `privacy.clear(['tat-ca'], 'all')`, `privacy.clear('history', 'all')`, `privacy.clear(['history'], 'mai')`
  ];
  for (const call of calls) assert.equal(await home.evaluate(`window.webcrm.${call}.then(() => 'nhận', () => 'từ chối')`), 'từ chối', call);
  await visit(home, '/xem');
  assert.equal(await inPage(home, `typeof window.webcrm + typeof window.require + typeof window.process`), 'undefinedundefinedundefined');
});
await test('giao diện không báo lỗi', async () => {
  // Các lời gọi sai cố ý ở trên không ghi lỗi vào giao diện.
  assert.deepEqual(pageErrors, []);
});

await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
await new Promise((r) => setTimeout(r, 800));
server.close();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${failed} lỗi. Ảnh chụp: ${SHOTS}`);
process.exit(failed ? 1 : 0);
