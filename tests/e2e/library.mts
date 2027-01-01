/** Giai đoạn 3 trên ứng dụng thật: dấu trang, lịch sử, tải xuống. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-lib-'));
const saved = join(work, 'tai-ve');

const BIG = randomBytes(6_000_000);
/** .ico 100 KB gồm cỡ 32 và cỡ 256, như nhiều website thật. */
const BIG_ICO = ((): Buffer => {
  const bitmap = Buffer.alloc(40 + 32 * 32 * 4 + 128);
  bitmap.writeUInt32LE(40, 0); bitmap.writeInt32LE(32, 4); bitmap.writeInt32LE(64, 8); bitmap.writeUInt16LE(1, 12); bitmap.writeUInt16LE(32, 14);
  for (let i = 0; i < 32 * 32; i++) bitmap.writeUInt32LE(0xffdc2626, 40 + i * 4);
  const large = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), randomBytes(100_000)]);
  const head = Buffer.alloc(38);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(2, 4);
  for (const [i, size, data, at] of [[0, 0, large, 38], [1, 32, bitmap, 38 + large.length]] as const) {
    head[6 + i * 16] = size; head[7 + i * 16] = size;
    head.writeUInt16LE(1, 10 + i * 16); head.writeUInt16LE(32, 12 + i * 16);
    head.writeUInt32LE(data.length, 14 + i * 16); head.writeUInt32LE(at, 18 + i * 16);
  }
  return Buffer.concat([head, large, bitmap]);
})();
const iconRequests: { host: string; path: string; cookie: string | undefined }[] = [];
const hash = (data: Buffer): string => createHash('sha256').update(data).digest('hex');
let ranged = 0;
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  const host = req.headers.host ?? '';
  if (host.includes('.localhost')) {
    iconRequests.push({ host, path: pathname, cookie: req.headers.cookie });
    if (pathname === '/favicon.ico' && !host.startsWith('khong-co')) return void res.setHeader('content-type', 'image/x-icon').end(BIG_ICO);
    if (pathname === '/favicon.ico') return void res.writeHead(404).end();
    return void res.setHeader('content-type', 'text/html').setHeader('set-cookie', 'a=1').end(`<title>${host}</title>${host.startsWith('khai-bao') ? '<link rel="icon" href="/favicon.ico">' : ''}`);
  }
  if (pathname === '/lon.bin') {
    const start = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
    if (start > 0) ranged++;
    res.writeHead(start ? 206 : 200, {
      'content-type': 'application/octet-stream', 'content-disposition': "attachment; filename*=UTF-8''b%C3%A1o%20c%C3%A1o.bin",
      'content-length': BIG.length - start, 'accept-ranges': 'bytes', etag: '"v1"',
      ...(start ? { 'content-range': `bytes ${start}-${BIG.length - 1}/${BIG.length}` } : {})
    });
    let at = start;
    const timer = setInterval(() => {
      if (at >= BIG.length) return void (clearInterval(timer), res.end());
      res.write(BIG.subarray(at, (at += 150_000)));
    }, 50);
    res.on('close', () => clearInterval(timer));
    return;
  }
  if (pathname === '/nho.txt' || pathname === '/cai-dat.exe') return void res.writeHead(200, { 'content-disposition': 'attachment' }).end('xin chào');
  const title = { '/duc-ba': 'Nhà thờ Đức Bà', '/la-vang': 'Đền thánh La Vang', '/tra-kieu': 'Trà Kiệu', '/phu-cam': 'Phủ Cam' }[pathname] ?? 'Trang chủ';
  res.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><title>${title}</title><link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><circle r='9'/></svg>">
    <h1>${title}</h1><a id="nho" href="/nho.txt" target="_blank">Tải</a>`);
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;

let app!: ElectronApplication;
let ui!: Page;
const pageErrors: string[] = [];
async function start(): Promise<void> {
  app = await _electron.launch({ args: ['.', `--user-data-dir=${join(work, 'du-lieu')}`, '--no-proxy-server'], env, colorScheme: null });
  ui = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
  ui.setDefaultTimeout(20_000);
  ui.on('pageerror', (e) => pageErrors.push(e.message));
  ui.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
  await until('sẵn sàng', async () => (await state()).tabs.length > 0);
}
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve(probe()).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const state = () => ui.evaluate(() => window.webcrm.getState());
const active = async () => { const s = await state(); return s.tabs.find((t) => t.id === s.activeTabId)!; };
const visit = async (path: string, title: string): Promise<void> => {
  await ui.evaluate((u) => window.webcrm.navigate(u), base + path);
  await until(title, async () => { const t = await active(); return t.title === title && !t.loading; });
};
const press = (keyCode: string, modifiers: string[]) => app.evaluate(({ webContents }, { keyCode, modifiers }) => {
  const target = webContents.getFocusedWebContents() ?? webContents.getAllWebContents()[0]!;
  for (const type of ['keyDown', 'keyUp'] as const) target.sendInputEvent({ type, keyCode, modifiers: modifiers as never });
}, { keyCode, modifiers });
const mod = process.platform === 'darwin' ? 'meta' : 'control';
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 300));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
/** Thay hộp thoại của hệ điều hành bằng câu trả lời có sẵn. */
const answer = (reply: { box?: number; open?: string; save?: string }) => app.evaluate(({ dialog }, r) => {
  dialog.showMessageBox = (async () => ({ response: r.box ?? 0, checkboxChecked: false })) as never;
  dialog.showOpenDialog = (async () => ({ canceled: !r.open, filePaths: r.open ? [r.open] : [] })) as never;
  dialog.showSaveDialog = (async () => ({ canceled: !r.save, filePath: r.save ?? '' })) as never;
}, reply);
const tree = () => ui.evaluate(() => window.webcrm.bookmarks.tree());
const history = (text = '') => ui.evaluate((t) => window.webcrm.history.list({ text: t, limit: 100 }), text);
const downloads = async () => (await ui.evaluate(() => window.webcrm.downloads.list(''))).items;
const bar = () => ui.getByRole('toolbar', { name: 'Thanh dấu trang' });
const aside = () => ui.getByRole('complementary', { name: 'Bảng bên' });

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
    await shot(`loi-tv-${failed}`).catch(() => undefined);
  }
}
await start();
await answer({ open: saved });
mkdirSync(saved);

await test('ngôi sao lưu trang, đổi tên và hiện trên thanh dấu trang', async () => {
  await visit('/duc-ba', 'Nhà thờ Đức Bà');
  await ui.getByRole('button', { name: 'Lưu vào dấu trang' }).click();
  await ui.getByLabel('Tên', { exact: true }).fill('Đức Bà Sài Gòn');
  await shot('11-luu-dau-trang');
  await ui.getByRole('button', { name: 'Lưu', exact: true }).click();
  await bar().getByRole('button', { name: 'Đức Bà Sài Gòn' }).waitFor();
  await ui.getByRole('button', { name: 'Sửa dấu trang' }).waitFor();
  const [node] = (await tree())[0]!.children;
  assert.equal(node?.type === 'bookmark' && node.icon?.startsWith('data:image/svg'), true);
});
await test('Ctrl+D lưu trang khác; bấm trên thanh dấu trang để mở', async () => {
  await visit('/la-vang', 'Đền thánh La Vang');
  await press('d', [mod]);
  await ui.getByRole('dialog', { name: 'Sửa dấu trang' }).waitFor();
  assert.ok(await app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL().startsWith('webcrm://ui')), 'gõ được ngay vào ô tên');
  await ui.getByRole('dialog', { name: 'Sửa dấu trang' }).getByRole('button', { name: 'Lưu', exact: true }).click();
  await bar().getByRole('button', { name: 'Đức Bà Sài Gòn' }).click();
  await until('mở', async () => (await active()).title === 'Nhà thờ Đức Bà');
});
await test('bảng bên thu hẹp trang web, không che', async () => {
  await press('o', [mod, 'shift']);
  await aside().waitFor();
  await until('dời sang phải', () => app.evaluate(({ BaseWindow }) => {
    const win = BaseWindow.getAllWindows()[0]!;
    const b = win.contentView.children.at(-1)!.getBounds();
    return b.x === 340 && b.width === win.getContentBounds().width - 340;
  }));
});
await test('tạo thư mục, kéo dấu trang vào, tìm không dấu, đổi tên', async () => {
  await ui.getByRole('button', { name: 'Thư mục mới' }).click();
  await ui.getByLabel('Tên thư mục').fill('Nhà thờ');
  await ui.getByRole('button', { name: 'Lưu', exact: true }).click();
  const folder = aside().getByRole('button', { name: 'Nhà thờ', exact: true });
  await folder.waitFor();
  await aside().getByRole('button', { name: 'Đức Bà Sài Gòn', exact: true }).dragTo(folder);
  await until('vào thư mục', async () => (await tree())[0]!.children.some((n) => n.type === 'folder' && n.children.some((c) => c.title === 'Đức Bà Sài Gòn')));
  await shot('12-dau-trang');
  await ui.getByRole('searchbox', { name: 'Tìm dấu trang' }).fill('duc ba');
  assert.equal(await aside().getByRole('listitem').count(), 1);
  await ui.getByRole('searchbox', { name: 'Tìm dấu trang' }).fill('');
});
await test('kéo để đổi thứ tự và sắp xếp theo tên', async () => {
  const order = async () => (await tree())[0]!.children.map((n) => n.title);
  assert.deepEqual(await order(), ['Đền thánh La Vang', 'Nhà thờ']);
  const source = aside().getByRole('button', { name: 'Đền thánh La Vang', exact: true });
  await source.dragTo(aside().getByRole('button', { name: 'Đức Bà Sài Gòn', exact: true }), { targetPosition: { x: 40, y: 3 } });
  await until('đứng trước trong thư mục', async () => {
    const f = (await tree())[0]!.children[0];
    return f?.type === 'folder' && f.children.map((c) => c.title).join() === 'Đền thánh La Vang,Đức Bà Sài Gòn';
  });
  const folder = (await tree())[0]!.children[0]!;
  const inside = async () => { const f = (await tree())[0]!.children[0]!; return f.type === 'folder' ? f.children : []; };
  await ui.evaluate(([node, id]) => window.webcrm.bookmarks.move(node, id, 0), [(await inside())[1]!, folder.id] as const);
  assert.equal((await inside())[0]!.title, 'Đức Bà Sài Gòn');
  await aside().getByRole('button', { name: 'Nhà thờ', exact: true }).click();
  await ui.getByRole('button', { name: 'Sắp xếp thư mục đang chọn theo tên' }).click();
  await until('xếp theo tên', async () => (await inside())[0]!.title === 'Đền thánh La Vang');
  if (!(await aside().getByRole('button', { name: 'Đức Bà Sài Gòn', exact: true }).isVisible())) await aside().getByRole('button', { name: 'Nhà thờ', exact: true }).click();
});
await test('menu thư mục và menu chuột phải trên thanh dấu trang', async () => {
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function (this: Electron.Menu) { (globalThis as never as { lastMenu: Electron.Menu }).lastMenu = this; };
  });
  const choose = (label: string) => until(label, () => app.evaluate((_e, label) => {
    const item = (globalThis as never as { lastMenu?: Electron.Menu }).lastMenu?.items.find((i) => i.label === label);
    item?.click();
    return Boolean(item);
  }, label));
  const n = (await state()).tabs.length;
  await bar().getByRole('button', { name: 'Nhà thờ' }).click();
  await choose('Đền thánh La Vang');
  await until('mở từ thư mục', async () => (await active()).title === 'Đền thánh La Vang');
  assert.equal((await state()).tabs.length, n);
  await bar().getByRole('button', { name: 'Nhà thờ' }).click({ button: 'right' });
  await choose('Sửa…');
  assert.equal(await ui.getByLabel('Tên thư mục').inputValue(), 'Nhà thờ');
  await ui.getByRole('button', { name: 'Hủy', exact: true }).click();
  await press('b', [mod, 'shift']);
  await bar().waitFor({ state: 'detached' });
  await press('b', [mod, 'shift']);
  await bar().waitFor();
  await visit('/duc-ba', 'Nhà thờ Đức Bà');
});
await test('từ chối địa chỉ sai khi sửa', async () => {
  await aside().getByRole('button', { name: 'Đức Bà Sài Gòn', exact: true }).hover();
  await ui.getByRole('button', { name: 'Sửa Đức Bà Sài Gòn' }).click();
  await ui.getByLabel('Địa chỉ', { exact: true }).fill('javascript:alert(1)');
  await ui.getByRole('button', { name: 'Lưu', exact: true }).click();
  const alert = ui.getByRole('alert');
  await alert.waitFor();
  assert.doesNotMatch(await alert.innerText(), /remote method|Error/);
  await ui.getByRole('button', { name: 'Hủy', exact: true }).click();
});
await test('xuất rồi nhập lại HTML giữ nguyên thư mục', async () => {
  const file = join(work, 'dau-trang.html');
  await answer({ save: file, open: file });
  await ui.getByRole('button', { name: 'Xuất dấu trang ra file HTML' }).click();
  await ui.getByText('Đã xuất dấu trang').waitFor();
  assert.match(readFileSync(file, 'utf8'), /NETSCAPE-Bookmark-file-1[\s\S]*Đức Bà Sài Gòn/);
  const before = JSON.stringify((await tree()).map((r) => r.children.map((c) => [c.title, c.type === 'folder' && c.children.map((x) => x.title)])));
  await aside().getByRole('button', { name: 'Nhà thờ', exact: true }).hover();
  await answer({ box: 1, open: file });
  await ui.getByRole('button', { name: 'Xóa Nhà thờ' }).click();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await tree())[0]!.children.length, 1, 'bấm Hủy thì không xóa');
  await answer({ box: 0, open: file });
  await ui.getByRole('button', { name: 'Xóa Nhà thờ' }).click();
  await until('đã xóa', async () => (await tree())[0]!.children.length === 0);
  await ui.getByRole('button', { name: 'Nhập dấu trang từ file HTML' }).click();
  await ui.getByText('Đã nhập 2 dấu trang và 1 thư mục.').waitFor();
  assert.equal(JSON.stringify((await tree()).map((r) => r.children.map((c) => [c.title, c.type === 'folder' && c.children.map((x) => x.title)]))), before);
});
await test('nhập file không phải dấu trang thì báo lỗi rõ', async () => {
  const file = join(work, 'sai.html');
  writeFileSync(file, '<p>không phải</p>');
  await answer({ open: file });
  await ui.getByRole('button', { name: 'Nhập dấu trang từ file HTML' }).click();
  await ui.getByText('File này không phải file dấu trang HTML.').waitFor();
});
await test('lịch sử: hiện theo ngày, tìm, mở lại, xóa một mục', async () => {
  await press('h', [mod]);
  await ui.getByRole('heading', { name: /^Hôm nay/ }).waitFor();
  await shot('13-lich-su');
  await ui.getByRole('searchbox', { name: 'Tìm trong lịch sử' }).fill('la vang');
  await until('lọc', async () => (await aside().getByRole('listitem').count()) === (await history('la vang')).length);
  await aside().getByRole('listitem').first().getByRole('button').first().click();
  await until('mở', async () => (await active()).title === 'Đền thánh La Vang');
  const count = (await history('la vang')).length;
  await aside().getByRole('listitem').first().hover();
  await ui.getByRole('button', { name: 'Xóa mục này' }).first().click();
  await until('đã xóa', async () => (await history('la vang')).length === count - 1);
  await ui.getByRole('searchbox', { name: 'Tìm trong lịch sử' }).fill('');
});
await test('lịch sử tự cập nhật khi mở trang mới', async () => {
  await visit('/moi', 'Trang chủ');
  await aside().getByRole('listitem').first().getByText('Trang chủ').waitFor();
});
await test('xóa lịch sử theo website và theo thời gian, có hỏi lại', async () => {
  await answer({ box: 1 });
  await ui.getByRole('button', { name: 'Xóa lịch sử' }).click();
  await new Promise((r) => setTimeout(r, 200));
  assert.ok((await history()).length > 0, 'bấm Hủy thì không xóa');
  await answer({ box: 0 });
  await aside().getByRole('listitem').first().hover();
  await ui.getByRole('button', { name: /^Xóa mọi trang của 127/ }).first().click();
  await until('website', async () => (await history()).length === 0);
  await visit('/duc-ba', 'Nhà thờ Đức Bà');
  await until('có lại', async () => (await history()).length === 1);
  await ui.getByLabel('Khoảng thời gian cần xóa').selectOption('hour');
  await ui.getByRole('button', { name: 'Xóa lịch sử' }).click();
  await until('một giờ', async () => (await history()).length === 0);
  await ui.getByText('Các trang bạn mở sẽ hiện ở đây.').waitFor();
});
await test('biểu tượng lớn vẫn hiện trên thanh dấu trang; dấu trang chưa mở lần nào cũng có', async () => {
  const port = new URL(base).port;
  const before = { url: (await active()).url, tree: JSON.stringify((await tree()).map((f) => f.children.map((n) => n.title))) };
  const site = (name: string, path = '/') => `http://${name}.localhost:${port}${path}`;
  const file = join(work, 'chua-mo.html');
  writeFileSync(file, `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A HREF="${site('khai-bao', '/bai/1')}">Khai báo</A><DT><A HREF="${site('mac-dinh')}">Mặc định</A><DT><A HREF="${site('khong-co')}">Không có</A></DL>`);
  await answer({ open: file });
  await ui.evaluate(() => window.webcrm.bookmarks.importHtml());
  const all = async () => {
    const list: { title: string; icon: string | null }[] = [];
    const walk = (nodes: Awaited<ReturnType<typeof tree>>[number]['children']): void => nodes.forEach((n) => void (n.type === 'folder' ? walk(n.children) : list.push(n)));
    (await tree()).forEach((f) => walk(f.children));
    return Object.fromEntries(list.map((b) => [b.title, b.icon]));
  };
  const icons = await until('tự tìm biểu tượng', async () => { const i = await all(); return i['Khai báo'] && i['Mặc định'] ? i : null; });
  assert.match(icons['Khai báo']!, /^data:image\/x-icon;base64,/);
  assert.equal(icons['Không có'], null);
  assert.ok(iconRequests.length > 0 && iconRequests.every((r) => !r.cookie && !r.path.startsWith('/bai')), 'chỉ hỏi trang chủ, không cookie');
  // Lưu bằng ngôi sao một trang có biểu tượng 100 KB, rồi xem hình có vẽ được thật không.
  await ui.evaluate((u) => window.webcrm.navigate(u), site('khai-bao', '/ngoi-sao'));
  await until('mở trang', async () => { const t = await active(); return t.url.endsWith('/ngoi-sao') && t.favicon; });
  await press('d', [mod]);
  const image = bar().getByRole('button', { name: /^khai-bao/ }).locator('img');
  await image.waitFor();
  assert.equal(await image.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth)), 32);
  await ui.keyboard.press('Escape');
  await shot('34-bieu-tuong-thanh-dau-trang');
  // Trả lại như cũ cho các bài sau.
  await answer({ open: saved });
  for (const folder of await tree()) for (const n of folder.children) {
    if (!before.tree.includes(JSON.stringify(n.title))) await ui.evaluate((r) => window.webcrm.bookmarks.remove(r), { type: n.type, id: n.id });
  }
  assert.equal(JSON.stringify((await tree()).map((f) => f.children.map((n) => n.title))), before.tree);
  await ui.evaluate((u) => window.webcrm.navigate(u), before.url);
  await until('trang cũ', async () => { const t = await active(); return t.url === before.url && !t.loading; });
});
await test('chọn thư mục tải và tải file từ liên kết mở tab mới', async () => {
  await press('j', [mod]);
  await answer({ open: saved });
  await ui.getByRole('button', { name: 'Đổi', exact: true }).click();
  await ui.getByText(`Lưu vào: ${saved}`).waitFor();
  const n = (await state()).tabs.length;
  const web = app.windows().find((w) => w.url().endsWith('/duc-ba'))!;
  await web.click('#nho');
  await until('tải xong', async () => (await downloads()).some((d) => d.fileName === 'nho.txt' && d.state === 'completed'));
  assert.equal(readFileSync(join(saved, 'nho.txt'), 'utf8'), 'xin chào');
  await until('tab trống tự đóng', async () => (await state()).tabs.length === n);
  await ui.getByText('Đã tải xong nho.txt').waitFor();
  await ui.getByRole('button', { name: 'Ẩn thông báo' }).click();
});
const item = (stateName: string) => ui.locator(`[data-download^="báo cáo"][data-state="${stateName}"]`);
await test('tiến trình thật, tạm dừng, tiếp tục, file nguyên vẹn', async () => {
  await ui.evaluate((u) => window.webcrm.navigate(u), `${base}/lon.bin`);
  await item('progressing').waitFor();
  await until('có tiến trình', async () => { const d = (await downloads())[0]!; return d.receivedBytes > 500_000 && d.receivedBytes < d.totalBytes && d.bytesPerSecond > 0; });
  await shot('14-tai-xuong');
  await ui.getByRole('button', { name: 'Tạm dừng báo cáo.bin' }).click();
  await item('paused').waitFor();
  await new Promise((r) => setTimeout(r, 300));
  const at = (await downloads())[0]!.receivedBytes;
  await new Promise((r) => setTimeout(r, 500));
  assert.equal((await downloads())[0]!.receivedBytes, at, 'đứng yên khi tạm dừng');
  await ui.getByRole('button', { name: 'Tiếp tục báo cáo.bin' }).click();
  await item('completed').waitFor();
  assert.equal(hash(readFileSync(join(saved, 'báo cáo.bin'))), hash(BIG));
});
await test('hủy tải, tải lại, không ghi đè file cũ', async () => {
  await ui.evaluate((u) => window.webcrm.navigate(u), `${base}/lon.bin`);
  await item('progressing').waitFor();
  await ui.getByRole('button', { name: 'Hủy tải báo cáo (1).bin' }).click();
  await item('cancelled').waitFor();
  await until('không để lại file', () => !existsSync(join(saved, 'báo cáo (1).bin')));
  await ui.getByRole('button', { name: 'Tải lại báo cáo (1).bin' }).click();
  await item('progressing').waitFor();
  await until('được một phần', async () => (await downloads())[0]!.receivedBytes > 800_000);
});
await test('mở file chạy được phải hỏi; file đã xóa thì báo rõ', async () => {
  await app.evaluate(({ shell }) => {
    const g = globalThis as never as { opened: string[] };
    g.opened = [];
    shell.openPath = async (p: string) => (g.opened.push(p), '');
  });
  await ui.getByRole('button', { name: 'nho.txt', exact: true }).click();
  const opened = () => app.evaluate(() => (globalThis as never as { opened: string[] }).opened.length);
  await until('mở', async () => (await opened()) === 1);
  await ui.evaluate((u) => window.webcrm.navigate(u), `${base}/cai-dat.exe`);
  const exe = ui.getByRole('button', { name: 'cai-dat.exe', exact: true });
  await until('tải exe', async () => (await downloads()).some((d) => d.fileName === 'cai-dat.exe' && d.state === 'completed'));
  await answer({ box: 1 });
  await exe.click();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await opened(), 1, 'bấm Hủy thì không chạy');
  await answer({ box: 0 });
  await exe.click();
  await until('đồng ý thì mở', async () => (await opened()) === 2);
  rmSync(join(saved, 'cai-dat.exe'));
  await exe.click();
  await ui.getByText('File đã bị xóa hoặc chuyển đi.').waitFor();
  await ui.getByRole('button', { name: 'Bỏ cai-dat.exe khỏi danh sách' }).click();
  await until('đã bỏ', async () => (await downloads()).every((d) => d.fileName !== 'cai-dat.exe'));
});
await test('kéo ổ khóa và kéo tab vào thanh dấu trang; trang đã lưu thì đổi chỗ', async () => {
  const titles = async () => (await tree())[0]!.children.map((n) => n.title);
  const first = bar().getByRole('button').first();
  const before = await titles();
  await visit('/tra-kieu', 'Trà Kiệu');
  await ui.getByRole('button', { name: 'Kết nối không được mã hóa' }).dragTo(first, { targetPosition: { x: 3, y: 12 } });
  await until('ổ khóa vào đầu thanh', async () => (await titles())[0] === 'Trà Kiệu');
  assert.equal((await tree())[0]!.children[0]!.type, 'bookmark');
  await ui.getByRole('button', { name: 'Sửa dấu trang' }).waitFor();

  await visit('/phu-cam', 'Phủ Cam');
  const order = (await state()).tabs.map((t) => t.id);
  await ui.locator('[data-tab-id][aria-selected=true]').dragTo(bar(), { targetPosition: { x: 700, y: 12 } });
  await until('tab vào cuối thanh', async () => (await titles()).at(-1) === 'Phủ Cam');
  assert.deepEqual((await state()).tabs.map((t) => t.id), order, 'tab giữ nguyên chỗ');

  await visit('/tra-kieu', 'Trà Kiệu');
  await ui.locator('[data-tab-id][aria-selected=true]').dragTo(bar(), { targetPosition: { x: 700, y: 12 } });
  await until('đổi chỗ, không lưu trùng', async () => (await titles()).at(-1) === 'Trà Kiệu');
  assert.deepEqual(await titles(), [...before, 'Phủ Cam', 'Trà Kiệu']);
  assert.equal(await ui.locator('[class*="ring-2 ring-blue-500 ring-inset"]').count(), 0);
});
await test('không có lỗi giao diện', async () => assert.deepEqual(pageErrors, []));
await test('đóng khi đang tải, mở lại: tải nối tiếp, dữ liệu còn nguyên', async () => {
  const exited = new Promise((done) => app.process().once('exit', done));
  await ui.evaluate(() => void window.webcrm.command('close-window')).catch(() => undefined);
  await exited;
  const received = ranged;
  await start();
  assert.ok(JSON.stringify(await tree()).includes('Đức Bà Sài Gòn'));
  await press('j', [mod]);
  await aside().waitFor();
  const d = (await downloads())[0]!;
  assert.equal(d.state, 'interrupted');
  assert.ok(d.receivedBytes > 500_000);
  await ui.getByRole('button', { name: 'Tiếp tục báo cáo (1).bin' }).click();
  await until('xong', async () => (await downloads())[0]!.state === 'completed', 10_000);
  assert.ok(ranged > received, 'máy chủ nhận yêu cầu tải nối');
  assert.equal(hash(readFileSync(join(saved, 'báo cáo (1).bin'))), hash(BIG));
  assert.deepEqual(readdirSync(saved).sort(), ['báo cáo (1).bin', 'báo cáo.bin', 'nho.txt']);
});

console.log(`\n${passed} đạt, ${failed} lỗi`);
await app.close().catch(() => undefined);
server.close();
process.exit(failed ? 1 : 0);
