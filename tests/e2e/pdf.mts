/** Đọc PDF trong tab và gợi ý khi mạng chậm, trên ứng dụng thật. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-pdf-'));

/** PDF ba trang, dựng tay để không cần thêm file mẫu. */
function samplePdf(): Buffer {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[4 0 R 6 0 R 8 0 R]/Count 3>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  for (const n of [1, 2, 3]) {
    const text = `BT /F1 40 Tf 72 700 Td (Page number ${n}) Tj ET`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${3 + n * 2} 0 R>>`, `<</Length ${text.length}>>stream\n${text}\nendstream`);
  }
  let body = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj${o}endobj\n`;
    return at;
  });
  const table = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  return Buffer.from(`${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${body.length}\n%%EOF`);
}
const pdf = samplePdf();
const VIEWER = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html';

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const html = (text: string): void => void res.setHeader('content-type', 'text/html; charset=utf-8').end(text);
  if (url.pathname === '/mau.pdf') res.setHeader('content-type', 'application/pdf').end(pdf);
  else if (url.pathname === '/nhung') html(`<title>Nhúng</title><iframe src="${VIEWER}"></iframe>`);
  else html('<title>Thánh lễ ở trang đã xem</title><h1>Trang</h1>');
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;
const app = await _electron.launch({ args: ['.', `--user-data-dir=${join(work, 'du-lieu')}`, '--no-proxy-server'], env, colorScheme: null });

async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(probe).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const ui: Page = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
ui.setDefaultTimeout(20_000);
const state = () => ui.evaluate(() => window.webcrm.getState());
const active = async () => { const s = await state(); return s.tabs.find((t) => t.id === s.activeTabId)!; };
const address = ui.getByRole('combobox', { name: 'Thanh địa chỉ' });
const go = async (text: string): Promise<void> => { await address.click(); await address.fill(text); await address.press('Enter'); };
/** Chạy mã trong trình đọc: khung con ở Electron mới, webContents riêng ở Electron 32. */
const viewer = (code: string) => app.evaluate(({ webContents }, { code, prefix }) => {
  const frames = webContents.getAllWebContents().flatMap((w) => [...w.mainFrame.framesInSubtree]);
  // Tab mới nhất đứng cuối.
  return frames.filter((f) => f.url === prefix).at(-1)!.executeJavaScript(code);
}, { code, prefix: VIEWER });
/** Lần đầu mở trình đọc trên máy Mac Intel của GitHub thường mất 3 đến 6 giây, lúc máy bận còn lâu hơn. */
const pages = () => until('nội dung PDF', async () => (await viewer("document.querySelector('pdf-viewer').viewport.getMostVisiblePage() + 1 && document.querySelector('pdf-viewer').shadowRoot.querySelector('#toolbar').docLength")) === 3, 30_000);
const zoom = () => viewer("Math.round(document.querySelector('pdf-viewer').viewport.getZoom() * 100)") as Promise<number>;
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 500));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
/** Bấm phím vào nơi đang giữ con trỏ. */
const press = (keyCode: string, modifiers: string[]) => app.evaluate(({ webContents }, { keyCode, modifiers }) => {
  const target = webContents.getFocusedWebContents()!;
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
    console.log(`✗ ${name}\n  ${error instanceof Error ? error.message.split('\n').slice(0, 6).join('\n  ') : String(error)}`);
    await shot(`loi-pdf-${failed}`).catch(() => undefined);
  }
}

await until('sẵn sàng', async () => (await state()).tabs.length > 0);

await test('trang tab mới: không còn ô tìm kiếm ở giữa, logo nằm gần thanh dấu trang', async () => {
  const main = ui.getByRole('main');
  await main.getByRole('heading', { name: 'WebCRM' }).waitFor();
  assert.equal(await main.getByRole('textbox').count(), 0);
  const gap = (await main.locator('img[src="/logo.svg"]').boundingBox())!.y - (await ui.getByRole('banner').boundingBox())!.height;
  assert.ok(gap >= 12 && gap <= 40, `khoảng cách ${gap}`);
});
await test('PDF trên web hiện đủ trang trong tab', async () => {
  await go(`${base}/mau.pdf`);
  await pages();
  assert.equal((await active()).url, `${base}/mau.pdf`);
  await shot('33-doc-pdf');
});
await test('thu phóng, tìm chữ trong PDF', async () => {
  const before = await zoom();
  await ui.evaluate(() => window.webcrm.command('zoom-in'));
  await until('phóng to', async () => (await zoom()) > before);
  await ui.evaluate(() => window.webcrm.command('zoom-reset'));
  await until('về 100%', async () => (await zoom()) === 100);
  await press('f', [mod]);
  await ui.getByPlaceholder('Tìm trong trang').fill('number 3');
  await until('tìm thấy', async () => (await active()).find?.matches === 1);
  await ui.getByPlaceholder('Tìm trong trang').press('Escape');
});
await test('Lưu thành PDF tải đúng file gốc, mở lại từ danh sách tải xuống', async () => {
  await app.evaluate(({ app }, dir) => app.setPath('downloads', dir), work);
  await ui.evaluate(() => window.webcrm.command('save-pdf'));
  const item = await until('tải xong', async () => (await ui.evaluate(() => window.webcrm.downloads.list(''))).items.find((d) => d.state === 'completed'));
  assert.equal(item.totalBytes, pdf.length);
  const n = (await state()).tabs.length;
  await ui.evaluate((id) => window.webcrm.downloads.run('open', id), item.id);
  await until('mở trong tab', async () => (await state()).tabs.length === n + 1 && (await active()).url.startsWith('file:') && !(await active()).loading);
  await pages();
});
await test('Ctrl+O mở file PDF trên máy, tên có dấu và ký tự lạ', async () => {
  const file = join(work, 'bài giảng #1 100%.pdf');
  writeFileSync(file, pdf);
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
  const n = (await state()).tabs.length;
  // Electron 32 không báo phím bấm trong trình đọc; trên Mac thanh menu hệ thống nhận Cmd+O thay.
  if (process.env['WEBCRM_LEGACY'] === '1') await ui.evaluate(() => window.webcrm.command('open-pdf'));
  else await press('o', [mod]);
  await until('tab mới', async () => (await state()).tabs.length === n + 1 && decodeURIComponent((await active()).url).endsWith('/bài giảng #1 100%.pdf'));
  await pages();
});
await test('website không tự nhúng được tiện ích đọc PDF', async () => {
  await go(`${base}/nhung`);
  await until('trang', async () => { const t = await active(); return t.title === 'Nhúng' && !t.loading; });
  // Khung bị chặn ở lại trang trống, hoặc đã bị hủy nên không đọc được địa chỉ.
  const opened = await app.evaluate(({ webContents }, prefix) => webContents.getAllWebContents().find((w) => w.getURL().endsWith('/nhung'))!.mainFrame.framesInSubtree.some((f) => {
    try { return f.url.startsWith(prefix); } catch { return false; }
  }), VIEWER);
  assert.equal(opened, false);
});
await test('mạng chậm: hiện trước trang đã xem, rồi thêm gợi ý từ khóa', async () => {
  await go(`${base}/le`);
  await until('trang', async () => (await active()).title.startsWith('Thánh lễ'));
  // Thay máy chủ gợi ý của Google bằng câu trả lời có sẵn, đến sau 1,5 giây.
  await app.evaluate(({ session }) => session.fromPartition('persist:profile-default').protocol.handle('https', async () => {
    await new Promise((r) => setTimeout(r, 1500));
    return Response.json(['q', ['thánh lễ chúa nhật', 'thánh lễ trực tuyến']]);
  }));
  await address.click();
  await address.pressSequentially('thánh lễ', { delay: 30 });
  await ui.getByRole('option', { name: /trang đã xem/ }).waitFor({ timeout: 1000 });
  assert.equal(await ui.getByRole('option', { name: 'thánh lễ trực tuyến' }).count(), 0);
  await ui.getByRole('option', { name: 'thánh lễ trực tuyến' }).waitFor();
  assert.equal(await address.inputValue(), 'thánh lễ');
  await address.press('Escape');
});

console.log(`\n${passed} đạt, ${failed} lỗi`);
await app.evaluate(({ app }) => app.exit()).catch(() => undefined);
server.close();
process.exit(failed ? 1 : 0);
