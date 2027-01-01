/** Tiện ích mở rộng trên ứng dụng thật. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { makeCrx, makeSigner, makeZip } from '../fixtures/crx.ts';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
const legacy = process.env['WEBCRM_LEGACY'] === '1';
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-tien-ich-'));
const signer = makeSigner();
const ICON = readFileSync('build/icon-linux/16x16.png');

const chan = (urlFilter: string): string => JSON.stringify([{ id: 1, action: { type: 'block' }, condition: { urlFilter } }]);
/** Tiện ích chính, từ "cửa hàng": chèn mã, chạy nền, nút, cửa sổ nhỏ, chặn mạng. */
const files = (version: string): Record<string, string | Buffer> => ({
  'manifest.json': JSON.stringify({
    manifest_version: 3, name: '__MSG_ten__', version, default_locale: 'vi', description: 'Tiện ích để thử', icons: { 16: 'i.png' },
    permissions: ['storage', 'tabs', 'cookies', 'contextMenus', 'declarativeNetRequest', 'scripting'], host_permissions: ['http://127.0.0.1/*'],
    background: { service_worker: 'nen.js' }, action: { default_popup: 'nho.html', default_icon: 'i.png' }, options_page: 'tuy-chon.html',
    content_scripts: [{ matches: ['http://*/*'], js: ['chen.js'] }],
    declarative_net_request: { rule_resources: [{ id: 'san', enabled: true, path: 'san.json' }, { id: 'tat', enabled: false, path: 'tat.json' }] }
  }),
  'san.json': chan('chan-san.js'), 'tat.json': chan('khong-chan.js'),
  'i.png': ICON,
  '_locales/vi/messages.json': JSON.stringify({ ten: { message: 'Người giúp việc' } }),
  'chen.js': `document.documentElement.dataset.chen = '${version}';
    addEventListener('hoi', async () => { document.documentElement.dataset.nen = JSON.stringify(await chrome.runtime.sendMessage('hoi').catch(String)); });`,
  'nen.js': `chrome.runtime.onMessage.addListener((m, s, reply) => { (async () => {
      const ra = {};
      const thu = async (ten, viec) => { try { ra[ten] = await viec(); } catch (e) { ra[ten] = 'lỗi: ' + e.message; } };
      await thu('tab', async () => (await chrome.tabs.query({ active: true })).map((t) => t.url));
      await thu('luu', async () => { const { n = 0 } = await chrome.storage.local.get('n'); await chrome.storage.local.set({ n: n + 1 }); return n + 1; });
      await thu('chan', () => chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1], addRules: [{ id: 1, action: { type: 'block' }, condition: { urlFilter: 'quangcao.js' } }] }).then(() => 'xong'));
      await thu('huy', () => chrome.action.setBadgeText({ text: '3' }).then(() => 'xong'));
      await thu('cookie', async () => (await chrome.cookies.getAll({})).map((c) => c.domain + ':' + c.name));
      await thu('file', async () => (await chrome.tabs.create({ url: 'file:///etc/passwd' }))?.id ?? 'không mở');
      await thu('noibo', async () => (await chrome.tabs.create({ url: 'webcrm://settings/' }))?.id ?? 'không mở');
      reply(ra);
    })(); return true; });`,
  'nho.html': '<!doctype html><meta charset="utf-8"><body style="width:260px;height:120px"><p id="p">…</p><a href="https://example.com/" target="_blank">ra ngoài</a><script src="nho.js"></script>',
  'nho.js': `chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => { p.textContent = 'Đang ở ' + t.url; });`,
  'tuy-chon.html': '<!doctype html><meta charset="utf-8"><title>Tùy chọn của tôi</title><a id="a" href="trang2.html">tiếp</a>',
  'trang2.html': '<!doctype html><meta charset="utf-8"><title>Trang hai</title>'
});
/** Tiện ích ít quyền, từ file zip: không được thấy gì ngoài phần của mình. */
const small = makeZip({
  'goi/manifest.json': JSON.stringify({ manifest_version: 2, name: 'Ít quyền', version: '1.0', permissions: ['storage'], browser_action: {}, background: { page: 'nen.html' } }),
  'goi/nen.html': '<script src="nen.js"></script>',
  'goi/nen.js': `setInterval(() => {
    const ra = window.ra = window.ra || {};
    chrome.tabs.query({}, (t) => { ra.tab = t.map((x) => [x.url ?? null, x.title ?? null]); });
    try { chrome.cookies.getAll({}, (c) => { ra.cookie = c ?? null; }); } catch (e) { ra.cookie = null; }
  }, 200); chrome.browserAction.onClicked.addListener((t) => { window.bam = t.url; });`
});

let version = '1.0';
const loaded: string[] = [];
const dnt = new Map<string, unknown>();
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  if (pathname === '/cua-hang') return void res.end(makeCrx(files(version), signer));
  loaded.push(pathname);
  dnt.set(pathname, req.headers['dnt']);
  if (pathname.endsWith('.js')) return void res.setHeader('content-type', 'text/javascript').end('');
  res.setHeader('set-cookie', 'phien=bi-mat; Max-Age=9999').setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><title>${pathname}</title><h1>Trang</h1><script src="/quangcao.js?${loaded.length}"></script><script src="/thuong.js?${loaded.length}"></script><script src="/chan-san.js"></script><script src="/khong-chan.js"></script>`);
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;
env['WEBCRM_STORE_URL'] = `${base}/cua-hang`;

let app!: ElectronApplication;
let ui!: Page;
const pageErrors: string[] = [];
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(probe).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
const state = (page = ui) => page.evaluate(() => window.webcrm.getState());
const active = async (page = ui) => { const s = await state(page); return s.tabs.find((t) => t.id === s.activeTabId)!; };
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
const visit = async (path: string, page = ui): Promise<void> => {
  await page.evaluate((u) => window.webcrm.navigate(u), base + path);
  await until(path, async () => { const t = await active(page); return t.url === base + path && t.title === path && !t.loading; });
};
/** Chạy mã trong tab đang ở một địa chỉ; trang của tiện ích và trang nền cũng tìm được. */
const inPage = <T,>(url: string, code: string): Promise<T> => app.evaluate(({ webContents }, { url, code }) =>
  webContents.getAllWebContents().filter((c) => !c.isDestroyed() && c.getURL().startsWith(url)).at(-1)!.executeJavaScript(code), { url, code }) as Promise<T>;
const ask = async (path: string): Promise<Record<string, unknown>> => {
  await inPage(base + path, `delete document.documentElement.dataset.nen; dispatchEvent(new Event('hoi'))`);
  return JSON.parse(await until('phần nền trả lời', () => inPage<string>(base + path, 'document.documentElement.dataset.nen')));
};
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 400));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
const openSection = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((c) => c.getURL() === 'webcrm://ui/index.html').forEach((c) => c.send('webcrm:ui-event', 'open-extensions')));
const answerDialog = (button: number) => app.evaluate(({ dialog }, button) => { dialog.showMessageBox = (async () => ({ response: button, checkboxChecked: false })) as never; }, button);
const chooseFile = (path: string) => app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never; }, path);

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
    await shot(`loi-ti-${failed}`).catch(() => undefined);
    if (process.env['DUNG']) process.exit(1);
  }
}

await start();
const store = `https://chromewebstore.google.com/detail/thu/${signer.id}`;
const installed = join(work, 'du-lieu', 'extensions', 'default');
const paste = async (): Promise<void> => {
  await openSection();
  await ui.getByLabel('Liên kết tiện ích').fill(store);
  await ui.getByRole('button', { name: 'Thêm', exact: true }).click();
};

await test('xem quyền trước khi cài; bấm Hủy thì không có gì được cài', async () => {
  await visit('/truoc');
  await paste();
  const box = ui.getByRole('dialog', { name: 'Thêm tiện ích?' });
  await box.getByText('Người giúp việc').waitFor();
  await box.getByText(/trên mọi website/).waitFor();
  await box.getByText(/cookie đăng nhập/).waitFor();
  await shot('33-them-tien-ich');
  assert.equal(existsSync(installed), false, 'chưa ghi gì lên đĩa');
  await box.getByRole('button', { name: 'Hủy' }).click();
  await box.waitFor({ state: 'detached' });
  assert.deepEqual((await state()).extensions.items, []);
});
await test('cài từ liên kết cửa hàng, có nút trên thanh công cụ', async () => {
  await paste();
  await ui.getByRole('dialog').getByRole('button', { name: 'Thêm tiện ích' }).click();
  await ui.getByRole('dialog').waitFor({ state: 'detached' });
  await until('nút', async () => (await state()).extensions.items.length === 1);
  const [item] = (await state()).extensions.items;
  assert.equal(item!.id, signer.id);
  assert.match(item!.icon ?? '', /^data:image\/png/);
  await ui.getByRole('article', { name: 'Người giúp việc' }).waitFor();
  await shot('34-quan-ly-tien-ich');
});
await test('mã chèn vào trang chạy; phần nền thấy tab, lưu được, đặt huy hiệu', async () => {
  await visit('/mot');
  assert.equal(await inPage(`${base}/mot`, 'document.documentElement.dataset.chen'), '1.0');
  const ra = await ask('/mot');
  assert.equal(ra['luu'], 1);
  assert.equal(ra['chan'], 'xong');
  // Electron 32 không cho bổ sung API vào service worker, nên phần nền kiểu mới thiếu các chức năng này.
  if (!legacy) {
    assert.deepEqual(ra['tab'], [`${base}/mot`]);
    await until('huy hiệu', async () => (await state()).extensions.items[0]!.badge === '3');
    assert.deepEqual(ra['cookie'], ['127.0.0.1:phien']);
    for (const name of ['file', 'noibo']) assert.ok(!Number.isInteger(ra[name]), `${name}: ${String(ra[name])}`);
  }
  assert.equal((await state()).tabs.some((t) => t.url.startsWith('file:') || (t.page === 'settings' && t.id === undefined)), false);
});
await test('tiện ích chặn được yêu cầu mạng, kể cả khi bật Yêu cầu không theo dõi', async () => {
  await ui.evaluate(() => window.webcrm.settings.set('privacy.doNotTrack', true));
  loaded.length = 0;
  await visit('/chan');
  assert.ok(loaded.includes('/thuong.js') && !loaded.includes('/quangcao.js'), loaded.join(' '));
  assert.ok(loaded.includes('/khong-chan.js') && !loaded.includes('/chan-san.js'), 'danh sách kèm sẵn');
  assert.equal(dnt.get('/chan'), '1');
  await ui.evaluate(() => window.webcrm.settings.set('privacy.doNotTrack', false));
});
await test('bấm nút mở cửa sổ nhỏ, thấy đúng trang đang mở, Esc đóng', async () => {
  await visit('/hai');
  await ui.getByRole('button', { name: /Người giúp việc/ }).click();
  const url = `chrome-extension://${signer.id}/nho.html`;
  await until('nội dung', async () => (await inPage<string>(url, 'document.body.innerText')).includes(`Đang ở ${base}/hai`));
  await until('cỡ vừa nội dung', () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => {
    const { width, height } = w.getBounds();
    return w.isVisible() && width >= 260 && width < 320 && height >= 120 && height < 180;
  })));
  await shot('35-cua-so-tien-ich');
  await app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((c) => c.getURL() === url)!.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }), url);
  await until('đóng', () => app.evaluate(({ webContents }, url) => !webContents.getAllWebContents().some((c) => c.getURL() === url), url));
});
await test('trang tùy chọn mở trong tab và đi tiếp được; website không mở được nó', async () => {
  await ui.evaluate((id) => window.webcrm.extensions.openOptions(id), signer.id);
  await until('tùy chọn', async () => (await active()).title === 'Tùy chọn của tôi');
  await inPage(`chrome-extension://${signer.id}/tuy-chon.html`, 'document.getElementById("a").click()');
  await until('trang hai', async () => (await active()).title === 'Trang hai');
  await visit('/ba');
  await inPage(`${base}/ba`, `location.href = 'chrome-extension://${signer.id}/tuy-chon.html'`);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal((await active()).url, `${base}/ba`);
});
await test('website không nhận API nào, và không đọc được trang nội bộ', async () => {
  assert.equal(await inPage(`${base}/ba`, '[typeof electron, typeof webcrm, typeof chrome?.tabs, typeof chrome?.cookies].join()'), 'undefined,undefined,undefined,undefined');
  assert.equal(await inPage(`${base}/ba`, `fetch('webcrm://newtab/').then(() => 'đọc được', () => 'bị chặn')`), 'bị chặn');
});
await test('tiện ích ít quyền từ file zip: không thấy địa chỉ tab, không đọc được cookie', async () => {
  const path = join(work, 'it-quyen.zip');
  writeFileSync(path, small);
  await chooseFile(path);
  await openSection();
  await ui.getByRole('button', { name: 'Chọn file' }).click();
  await ui.getByText('Không đòi quyền đặc biệt nào').first().waitFor();
  await ui.getByRole('dialog').getByRole('button', { name: 'Thêm tiện ích' }).click();
  await until('hai tiện ích', async () => (await state()).extensions.items.length === 2);
  await visit('/kin');
  const id = (await state()).extensions.items[1]!.id;
  const background = `chrome-extension://${id}/nen.html`;
  const ra = await until('trang nền', async () => { const r = await inPage<{ tab?: unknown[][]; cookie: unknown } | undefined>(background, 'window.ra'); return r?.tab?.length ? r : null; });
  assert.ok(ra.tab!.every(([url, title]) => url === null && title === null), JSON.stringify(ra.tab));
  assert.equal(ra.cookie ?? null, null);
  await ui.getByRole('button', { name: 'Ít quyền' }).click();
  await until('được biết trang vừa bấm', async () => (await inPage(background, 'window.bam')) === `${base}/kin`);
});
await test('cửa sổ riêng tư không chạy tiện ích', async () => {
  const before = app.windows().length;
  await ui.evaluate(() => window.webcrm.command('new-private-window'));
  const hidden = await until('cửa sổ riêng tư', () => app.windows().length > before && app.windows().find((w) => w.url().includes('?private')));
  await until('sẵn sàng', async () => (await state(hidden)).isPrivate);
  await visit('/rieng-tu', hidden);
  assert.equal(await inPage(`${base}/rieng-tu`, 'document.documentElement.dataset.chen ?? "không"'), 'không');
  assert.deepEqual((await state(hidden)).extensions.items, []);
  assert.equal(await hidden.getByRole('button', { name: 'Tiện ích', exact: true }).count(), 0);
  await inPage(`${base}/kin`, `delete document.documentElement.dataset.nen; dispatchEvent(new Event('hoi'))`);
  const tabs = await until('phần nền', () => inPage<string>(`${base}/kin`, 'document.documentElement.dataset.nen'));
  assert.ok(!tabs.includes('rieng-tu'), 'tiện ích không thấy tab riêng tư');
  await hidden.evaluate(() => window.webcrm.command('close-window')).catch(() => undefined);
  await until('đóng', () => !app.windows().includes(hidden));
});
await test('xóa cookie và dữ liệu website không làm tiện ích ngừng chạy', async () => {
  await ui.evaluate(() => window.webcrm.privacy.clear(['cookies'], 'hour'));
  await visit('/sau-khi-xoa');
  assert.equal(typeof (await ask('/sau-khi-xoa'))['luu'], 'number');
});
await test('mở lại ứng dụng: tiện ích còn đó, phần nền chạy, dữ liệu còn', async () => {
  const before = Number((await ask('/sau-khi-xoa'))['luu']);
  await quit();
  await start();
  await until('hai nút', async () => (await state()).extensions.items.length === 2);
  loaded.length = 0;
  await visit('/mo-lai');
  assert.ok(loaded.includes('/khong-chan.js') && !loaded.includes('/chan-san.js'), 'danh sách kèm sẵn');
  assert.equal(await inPage(`${base}/mo-lai`, 'document.documentElement.dataset.chen'), '1.0');
  assert.equal((await ask('/mo-lai'))['luu'], before + 1);
});
await test('tắt thì ngừng chạy, bật lại thì chạy', async () => {
  await openSection();
  const item = ui.getByRole('article', { name: 'Người giúp việc' });
  await item.getByRole('switch').click();
  await until('còn một nút', async () => (await state()).extensions.items.length === 1);
  await visit('/tat');
  assert.equal(await inPage(`${base}/tat`, 'document.documentElement.dataset.chen ?? "không"'), 'không');
  await openSection();
  await item.getByRole('switch').click();
  await until('hai nút', async () => (await state()).extensions.items.length === 2);
  await visit('/bat');
  assert.equal(await inPage(`${base}/bat`, 'document.documentElement.dataset.chen'), '1.0');
});
await test('tìm bản mới: hỏi lại rồi mới thay, giữ dữ liệu', async () => {
  await openSection();
  const item = ui.getByRole('article', { name: 'Người giúp việc' });
  await item.getByRole('button', { name: 'Tìm bản mới' }).click();
  await ui.getByText(/đang là bản mới nhất/).waitFor();
  await ui.getByRole('dialog').getByRole('button', { name: 'Đóng' }).last().click();
  version = '1.1';
  await item.getByRole('button', { name: 'Tìm bản mới' }).click();
  await ui.getByRole('dialog').getByText(/Phiên bản 1.1, thay cho bản 1.0/).waitFor();
  await ui.getByRole('dialog').getByRole('button', { name: 'Thay thế' }).click();
  await item.getByText('1.1').waitFor();
  await visit('/moi');
  assert.equal(await inPage(`${base}/moi`, 'document.documentElement.dataset.chen'), '1.1');
  assert.ok(Number((await ask('/moi'))['luu']) > 2);
  assert.equal(readdirSync(join(installed, signer.id)).length, 1, 'bản cũ đã được xóa');
});
await test('gói bị sửa hoặc không phải tiện ích thì bị từ chối', async () => {
  const bad = makeCrx(files('9.0'), signer);
  bad[bad.length - 100]! ^= 1;
  writeFileSync(join(work, 'hong.crx'), bad);
  writeFileSync(join(work, 'khac.zip'), makeZip({ 'a.txt': 'x' }));
  for (const [name, text] of [['hong.crx', /Chữ ký của tiện ích không đúng/], ['khac.zip', /không phải tiện ích/]] as const) {
    await chooseFile(join(work, name));
    await openSection();
    await ui.getByRole('button', { name: 'Chọn file' }).click();
    await ui.getByRole('dialog').getByText(text).waitFor();
    await ui.getByRole('dialog').getByRole('button', { name: 'Đóng' }).last().click();
  }
});
await test('hồ sơ khác không có tiện ích của hồ sơ này', async () => {
  const before = app.windows().length;
  await ui.evaluate(() => window.webcrm.profiles.create('Giáo xứ', 'user'));
  const other = await until('cửa sổ mới', async () => {
    for (const w of app.windows()) if (w !== ui && w.url().startsWith('webcrm://ui') && (await state(w)).profile.name === 'Giáo xứ') return w;
    return null;
  });
  assert.ok(app.windows().length > before);
  await visit('/ho-so-khac', other);
  assert.equal(await inPage(`${base}/ho-so-khac`, 'document.documentElement.dataset.chen ?? "không"'), 'không');
  // Cửa sổ có thể đóng xong trước khi lệnh này kịp trả lời.
  await other.evaluate(() => window.webcrm.command('close-window')).catch((e: Error) => { if (!/has been closed/.test(e.message)) throw e; });
  await until('đóng', () => !app.windows().includes(other));
});
await test('gỡ tiện ích: hết nút, hết file', async () => {
  await openSection();
  const item = ui.getByRole('article', { name: 'Người giúp việc' });
  await answerDialog(1);
  await item.getByRole('button', { name: 'Gỡ' }).click();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await state()).extensions.items.length, 2, 'đổi ý thì còn nguyên');
  await answerDialog(0);
  await item.getByRole('button', { name: 'Gỡ' }).click();
  await item.waitFor({ state: 'detached' });
  assert.equal(existsSync(join(installed, signer.id)), false);
  await visit('/het');
  assert.equal(await inPage(`${base}/het`, 'document.documentElement.dataset.chen ?? "không"'), 'không');
});
await test('giao diện không báo lỗi nào', async () => assert.deepEqual(pageErrors, []));

await quit();
server.close();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${failed} lỗi`);
process.exit(failed ? 1 : 0);
