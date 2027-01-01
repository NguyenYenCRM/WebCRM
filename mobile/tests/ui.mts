/**
 * Thử giao diện điện thoại trong Chromium với phần chạy trên máy được thay bằng bản giả.
 * Chạy: npm run mobile:build && node mobile/tests/ui.mts [thư mục lưu ảnh]
 * Phần thật (khung web, cookie, tải file) được thử trên máy giả lập Android và iPhone, xem .github/workflows/mobile.yml.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium, type Page } from 'playwright-core';
import { FAKE_KEY, startFakeSupabase } from '../../tests/support/fake-supabase.mts';

const shots = process.argv[2];
const dist = new URL('../ui/dist/', import.meta.url);
const server = createServer((req, res) => {
  const name = req.url === '/' ? 'index.html' : req.url!.slice(1);
  try {
    res.setHeader('Content-Type', name.endsWith('.html') ? 'text/html' : name.endsWith('.js') ? 'text/javascript' : 'image/svg+xml');
    res.end(readFileSync(new URL(name, dist)));
  } catch { res.statusCode = 404; res.end(); }
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

/** Phần chạy trên máy, bản giả: ghi lại mọi lệnh và trả lời như Android. */
function fakeNative(options: { platform: string; state: string | null; launchUrl: string | null }): void {
  type Reply = { status: number; text: string } | null;
  const w = window as unknown as Record<string, unknown> & { webcrmPort: { onmessage: ((e: { data: string }) => void) | null } };
  const calls: { method: string; args: Record<string, unknown> }[] = [];
  const files: Record<string, string> = {};
  const secrets: Record<string, string | null> = {};
  const answer = (data: unknown): void => { setTimeout(() => w.webcrmPort.onmessage?.({ data: JSON.stringify(data) }), 0); };
  const event = (e: unknown): void => answer({ event: e });
  const page = (id: unknown, url: unknown): void => {
    event({ type: 'tab', id, url, title: '', loading: true, progress: 40, back: false, forward: false, error: null });
    const category = { 'lua-dao.vn': 'danger', 'nguoi-lon.vn': 'adult' }[new URL(String(url)).host];
    if (category && !w['accepted']) return event({ type: 'tab', id, url, title: '', loading: false, progress: 0, back: true, forward: false, error: { code: `BLOCKED_${category}`, message: '' } });
    const bad = String(url).includes('hong.vn');
    event({ type: 'tab', id, url, title: bad ? '' : `Trang ${new URL(String(url)).host}`, loading: false, progress: 100, back: false, forward: false, error: bad ? { code: 'DNS', message: 'Không tìm thấy máy chủ.' } : null });
  };
  Object.assign(w, {
    calls, files, secrets, event,
    webcrmPort: {
      onmessage: null,
      postMessage(text: string) {
        const { id, method, args } = JSON.parse(text) as { id: number; method: string; args: Record<string, unknown> };
        calls.push({ method, args });
        let result: unknown = null;
        if (method === 'ready') result = { platform: options.platform, privateTabs: true, insets: { top: 24, bottom: 16, left: 0, right: 0, keyboard: false }, systemDark: false, state: options.state, history: null, library: null, launchUrl: options.launchUrl };
        if (method === 'save') files[String(args['name'])] = String(args['text']);
        if (method === 'fetchText') result = { ok: false, status: 503, text: '' };
        if (method === 'fetchText' && String(args['url']).includes('/complete/search')) result = { ok: true, status: 200, text: '["x",["lịch phụng vụ 2027","lịch công giáo"]]' };
        if (method === 'fetchText' && String(args['url']).endsWith('.rss')) result = { ok: true, status: 200, text: `<rss>${[1, 2, 3, 4, 5, 6].map((n) => `<item><title>Tin ${n} ${args['url']}</title><link>https://bao.vn/${n}?${args['url']}</link><pubDate>${new Date(Date.now() - n * 3.6e6).toUTCString()}</pubDate></item>`).join('')}</rss>` };
        const news = method === 'fetchText' && /rss|feed/.test(String(args['url']));
        if (news && w['offline']) result = { ok: false, status: 0, text: '' };
        if (news && w['hang'] && String(args['url']).includes('vnexpress')) return;
        if (method === 'secretRead') result = secrets[String(args['name'])] ?? null;
        if (method === 'secretWrite') secrets[String(args['name'])] = args['text'] as string | null;
        if (method === 'request') {
          const reply = (w as unknown as { server(a: unknown): Promise<Reply> }).server(args);
          return void reply.then((r) => answer(r ? { id, result: r } : { id, error: 'Không có mạng' }));
        }
        answer({ id, result });
        if (method === 'tabAccept') { w['accepted'] = true; page(args['id'], 'https://lua-dao.vn/'); }
        if (method === 'tabOpen' || method === 'tabLoad') page(args['id'], args['url']);
      }
    }
  });
}
type Call = { method: string; args: Record<string, unknown> };
const calls = (page: Page, method: string): Promise<Call[]> => page.evaluate((m) => (window as unknown as { calls: Call[] }).calls.filter((c) => c.method === m), method);
const last = async (page: Page, method: string): Promise<Record<string, unknown>> => (await calls(page, method)).at(-1)!.args;
const emit = (page: Page, event: unknown): Promise<void> => page.evaluate((e) => (window as unknown as { event(e: unknown): void }).event(e), event);
const saved = async (page: Page, name: string): Promise<any> => {
  await page.waitForTimeout(700);
  return JSON.parse(await page.evaluate((n) => (window as unknown as { files: Record<string, string> }).files[n] ?? 'null', name));
};

/** Đứng thay mọi máy chủ mà `request` gọi tới. */
const sync = await startFakeSupabase();
type Sent = { url: string; method: string; headers: Record<string, string>; body: string | null; stream: boolean; id: string };
async function reach(sent: Sent): Promise<{ status: number; text: string } | null> {
  const url = new URL(sent.url);
  if (url.host.endsWith('.supabase.co')) {
    const reply = await fetch(sync.url + url.pathname + url.search, { method: sent.method, headers: { ...sent.headers, apikey: FAKE_KEY }, body: sent.body }).catch(() => null);
    return reply && { status: reply.status, text: await reply.text() };
  }
  return null;
}

const marks = async (page: Page): Promise<string[]> => (await saved(page, 'library')).nodes.filter((n: any) => n.kind === 'bookmark').map((n: any) => n.title);

const browser = await chromium.launch(process.env['CHROME'] ? { executablePath: process.env['CHROME'] } : { channel: 'chrome' });
let passed = 0;
async function test(name: string, viewport: { width: number; height: number }, body: (page: Page) => Promise<void>, options: Partial<Parameters<typeof fakeNative>[0]> = {}): Promise<void> {
  // Chạy riêng vài bài khi đang sửa: ONLY='đăng nhập|máy thứ hai'
  if (process.env['ONLY'] && !new RegExp(process.env['ONLY']).test(name)) return;
  const context = await browser.newContext({ viewport, hasTouch: true, locale: 'vi-VN', deviceScaleFactor: 1 });
  await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(4000);
  await page.exposeFunction('server', (sent: Sent) => reach(sent));
  await page.addInitScript(fakeNative, { platform: 'android', state: null, launchUrl: null, ...options });
  try {
    await page.goto(base);
    await body(page);
    assert.deepEqual(errors, []);
    passed++;
    console.log(`đạt  ${name}`);
  } catch (error) {
    process.exitCode = 1;
    console.log(`HỎNG ${name}\n`, error);
    if (shots) await page.screenshot({ path: `${shots}/hong-${passed}.png` });
  }
  await context.close();
}
const shot = async (page: Page, name: string): Promise<void> => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const PHONE = { width: 390, height: 800 };
const TABLET = { width: 1180, height: 820 };
const open = async (page: Page, text: string): Promise<void> => {
  await page.getByLabel('Địa chỉ hoặc từ khóa').click();
  await page.getByLabel('Địa chỉ hoặc từ khóa').fill(text);
  await page.keyboard.press('Enter');
};

await test('trang chủ có bốn cột tin và không hiện khung web', PHONE, async (page) => {
  for (const name of ['Giáo hội', 'Việt Nam', 'Quốc tế', 'Sức khỏe']) await page.getByRole('region', { name: `Tin ${name}` }).waitFor();
  await page.getByText(/^Tin 1 .*the-gioi/).first().waitFor();
  assert.equal((await last(page, 'tabShow'))['id'], null);
  await shot(page, 'trang-chu');
});
await test('một nguồn tin treo thì các nguồn khác vẫn hiện ngay', PHONE, async (page) => {
  await page.addInitScript(() => { (window as unknown as Record<string, unknown>)['hang'] = true; });
  await page.reload();
  await page.getByText(/^Tin 1 .*tuoitre.*the-gioi/).first().waitFor();
});
await test('mở lúc chưa có mạng thì tự lấy lại tin', PHONE, async (page) => {
  await page.addInitScript(() => { (window as unknown as Record<string, unknown>)['offline'] = true; });
  await page.reload();
  await page.getByText(/Chưa lấy được tin/).first().waitFor();
  await page.evaluate(() => { (window as unknown as Record<string, unknown>)['offline'] = false; });
  await page.getByText(/^Tin 1 .*the-gioi/).first().waitFor({ timeout: 9000 });
});
await test('gõ địa chỉ thì mở trang, gõ chữ thì tìm; khung web nằm đúng giữa hai thanh', PHONE, async (page) => {
  await open(page, 'vatican.va');
  assert.equal((await last(page, 'tabOpen'))['url'], 'https://vatican.va/');
  await page.waitForTimeout(100);
  assert.notEqual((await last(page, 'tabShow'))['id'], null);
  const box = await last(page, 'layout') as { y: number; height: number };
  assert.ok(box.y >= 24 + 50 && box.y + box.height <= 800 - 16 - 48, JSON.stringify(box));
  await open(page, 'kinh thánh & lời Chúa');
  assert.equal((await last(page, 'tabLoad'))['url'], 'https://www.google.com/search?q=kinh%20th%C3%A1nh%20%26%20l%E1%BB%9Di%20Ch%C3%BAa');
});
await test('gợi ý lấy từ dấu trang, lịch sử và công cụ tìm kiếm; đang gõ thì khung web ẩn', PHONE, async (page) => {
  await open(page, 'vatican.va');
  await page.getByLabel('Địa chỉ hoặc từ khóa').click();
  await page.getByLabel('Địa chỉ hoặc từ khóa').fill('vatican');
  await page.locator('.suggestions').getByText('Trang vatican.va').waitFor();
  assert.equal((await last(page, 'tabShow'))['id'], null);
  await page.getByText('lịch phụng vụ 2027').waitFor();
  await shot(page, 'goi-y');
  await page.getByRole('button', { name: 'Hủy' }).click();
  await page.waitForTimeout(50);
  assert.notEqual((await last(page, 'tabShow'))['id'], null);
});
await test('dấu trang: lưu, sửa vào thư mục, tìm không dấu, xuất, xóa', PHONE, async (page) => {
  await open(page, 'vatican.va');
  await page.getByLabel('Lưu dấu trang').click();
  await page.getByLabel('Sửa dấu trang').click();
  await page.getByLabel('Tên').fill('Tòa Thánh');
  await page.getByLabel(/Thư mục/).fill('Giáo hội');
  await page.getByRole('button', { name: 'Lưu' }).click();
  await page.getByPlaceholder('Tìm dấu trang').fill('toa thanh');
  await page.getByRole('heading', { name: 'Giáo hội' }).waitFor();
  await page.getByRole('button', { name: 'Xuất ra file' }).click();
  assert.match(String((await last(page, 'exportFile'))['text']), /<H3>Giáo hội<\/H3>[\s\S]*Tòa Thánh/);
  await page.getByLabel('Sửa Tòa Thánh').click();
  await page.getByRole('button', { name: 'Xóa' }).click();
  assert.deepEqual(await marks(page), []);
});
await test('nhập dấu trang từ file HTML của bản máy tính', PHONE, async (page) => {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Dấu trang', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'b.html', mimeType: 'text/html', buffer: Buffer.from('<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Thanh</H3><DL><p><DT><A HREF="https://a.vn/">Một</A></DL><p><DT><H3>Báo</H3><DL><p><DT><A HREF="https://b.vn/">Hai</A><DT><A HREF="javascript:1">X</A></DL><p></DL>') });
  await page.getByText('Đã nhập 2 dấu trang.').waitFor();
  assert.deepEqual(await marks(page), ['Một', 'Hai']);
  await page.getByRole('heading', { name: 'Báo' }).waitFor();
});
await test('lịch sử được ghi, tab riêng tư thì không và không được lưu', PHONE, async (page) => {
  await open(page, 'vatican.va');
  await page.getByRole('button', { name: 'Menu' }).click();
  await shot(page, 'menu');
  await page.getByRole('button', { name: 'Tab riêng tư' }).click();
  await page.getByRole('heading', { name: 'Tab riêng tư' }).waitFor();
  await shot(page, 'rieng-tu');
  await open(page, 'bimat.vn');
  assert.equal((await last(page, 'tabOpen'))['private'], true);
  assert.deepEqual((await saved(page, 'history')).map((h: any) => h.url), ['https://vatican.va/']);
  assert.ok(!JSON.stringify(await saved(page, 'state')).includes('bimat'));
  await page.getByRole('button', { name: /tab đang mở/ }).click();
  await page.getByRole('button', { name: 'Riêng tư (1)' }).waitFor();
});
await test('chữ gõ trong tab riêng tư không được gửi đi để lấy gợi ý', PHONE, async (page) => {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Tab riêng tư' }).click();
  await page.getByLabel('Địa chỉ hoặc từ khóa').click();
  await page.getByLabel('Địa chỉ hoặc từ khóa').fill('chuyện riêng');
  await page.waitForTimeout(400);
  assert.ok(!(await calls(page, 'fetchText')).some((c) => String(c.args['url']).includes('suggest')));
});
await test('đóng tab, mở lại tab vừa đóng, đóng tab cuối thì còn một tab mới', PHONE, async (page) => {
  await open(page, 'vatican.va');
  await page.getByRole('button', { name: /tab đang mở/ }).click();
  await page.getByLabel('Đóng tab Trang vatican.va').click();
  await page.getByRole('heading', { name: 'WebCRM' }).waitFor();
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Mở lại tab' }).click();
  await page.waitForTimeout(50);
  assert.equal((await calls(page, 'tabOpen')).length, 2);
  assert.equal((await calls(page, 'tabClose')).length, 1);
});
await test('trang lỗi có nút Thử lại và khung web được ẩn', PHONE, async (page) => {
  await open(page, 'hong.vn');
  await page.getByText('Không tìm thấy máy chủ.').waitFor();
  assert.equal((await last(page, 'tabShow'))['id'], null);
  await page.getByRole('button', { name: 'Thử lại' }).click();
  assert.equal((await calls(page, 'tabReload')).length, 1);
  assert.deepEqual(await saved(page, 'history'), []);
});
await test('trang bị chặn: cảnh báo, vẫn mở, cho phép trong Cài đặt', PHONE, async (page) => {
  const methods = await page.evaluate(() => (window as unknown as { calls: { method: string }[] }).calls.map((c) => c.method));
  assert.ok(methods.includes('safety') && !methods.slice(0, methods.indexOf('safety')).includes('tabOpen'));
  await open(page, 'nguoi-lon.vn');
  await page.getByRole('heading', { name: 'Trang này đã bị chặn' }).waitFor();
  assert.equal((await last(page, 'tabShow'))['id'], null);
  assert.equal(await page.getByRole('button', { name: /vẫn mở/ }).count(), 0);
  assert.deepEqual(await page.getByRole('alert').getByRole('button').allTextContents(), ['Rời khỏi trang này']);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await page.getByText('Trang luôn được mở').click();
  await page.getByLabel('Thêm trang bị chặn nhầm').fill('https://www.nguoi-lon.vn/a');
  await page.getByLabel('Thêm trang bị chặn nhầm').press('Enter');
  await page.getByRole('switch', { name: 'Chặn trang cờ bạc, cá cược' }).click();
  await shot(page, 'cai-dat-chan');
  const { source, ...sent } = await last(page, 'safety');
  assert.deepEqual(sent, { danger: true, adult: true, gambling: false, allowed: ['nguoi-lon.vn'] });
  assert.match(String(source), /^https:\/\/raw\.githubusercontent\.com\//);
  assert.deepEqual((await saved(page, 'state')).settings.allowed, ['nguoi-lon.vn']);
  await page.getByRole('button', { name: 'Đóng' }).click();
  await open(page, 'lua-dao.vn');
  await page.getByRole('heading', { name: 'Trang này có thể nguy hiểm' }).waitFor();
  await shot(page, 'canh-bao');
  assert.deepEqual(await saved(page, 'history'), []);
  await page.getByRole('button', { name: 'Rời khỏi trang này' }).click();
  assert.equal((await calls(page, 'tabBack')).length, 1);
  await page.getByRole('button', { name: /vẫn mở/ }).click();
  await page.getByRole('heading', { name: 'Trang này có thể nguy hiểm' }).waitFor({ state: 'detached' });
  assert.equal((await calls(page, 'tabAccept')).length, 1);
});
await test('nút Quay lại của Android: đóng menu, về trang chủ, rồi thu nhỏ', PHONE, async (page) => {
  await open(page, 'vatican.va');
  await page.getByRole('button', { name: 'Menu' }).click();
  await emit(page, { type: 'back' });
  await page.getByRole('complementary', { name: 'Menu' }).waitFor({ state: 'detached' });
  await emit(page, { type: 'back' });
  await page.getByRole('heading', { name: 'WebCRM' }).waitFor();
  await emit(page, { type: 'back' });
  await page.waitForTimeout(50);
  assert.equal((await calls(page, 'minimize')).length, 1);
});
await test('trang mở tab mới, tải file, ứng dụng khác nhờ mở địa chỉ', PHONE, async (page) => {
  await open(page, 'vatican.va');
  const opener = (await last(page, 'tabOpen'))['id'];
  await emit(page, { type: 'opened', id: 'n1', opener, private: false, url: 'https://con.vn/', background: false });
  await page.waitForTimeout(50);
  assert.equal((await last(page, 'tabShow'))['id'], 'n1');
  await emit(page, { type: 'back' });
  await page.waitForTimeout(50);
  assert.equal((await last(page, 'tabShow'))['id'], opener);
  await emit(page, { type: 'download', id: 'd1', name: 'kinh.pdf', status: 'running', received: 1000, total: 4000 });
  await page.getByText('Đang tải kinh.pdf').waitFor();
  await emit(page, { type: 'download', id: 'd1', name: 'kinh.pdf', status: 'done', received: 4000, total: 4000 });
  await page.getByText('Đã tải xong kinh.pdf').waitFor();
  await emit(page, { type: 'open', url: 'https://ngoai.vn/' });
  await page.waitForTimeout(50);
  assert.equal((await last(page, 'tabOpen'))['url'], 'https://ngoai.vn/');
  await emit(page, { type: 'open', url: 'file:///etc/passwd' });
  await page.waitForTimeout(50);
  assert.equal((await calls(page, 'tabOpen')).length, 2);
});
const STATE = JSON.stringify({ settings: { theme: 'dark', engine: 'duckduckgo', zoom: 125 }, tabs: [{ id: 'a', url: 'https://mot.vn/', title: 'Một' }, { id: 'b', url: 'https://hai.vn/', title: 'Hai' }, { id: 'x', url: 'javascript:alert(1)' }], active: 'b', bookmarks: 'hỏng' });
await test('khôi phục phiên: chỉ tab đang dùng được nạp, dữ liệu hỏng bị bỏ qua', TABLET, async (page) => {
  await page.getByRole('tab', { name: 'Hai' }).waitFor();
  assert.deepEqual((await calls(page, 'tabOpen')).map((c) => [c.args['url'], c.args['zoom']]), [['https://hai.vn/', 125]]);
  assert.equal(await page.getByRole('tab').count(), 2);
  await page.getByRole('tab', { name: 'Một' }).click();
  assert.equal((await calls(page, 'tabOpen')).length, 2);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.waitForTimeout(100);
  assert.ok(Number((await last(page, 'layout'))['width']) <= 1180 - 330);
  await shot(page, 'may-tinh-bang-menu');
}, { state: STATE });
await test('cài đặt và xóa dữ liệu', PHONE, async (page) => {
  await open(page, 'vatican.va');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await shot(page, 'cai-dat');
  await page.getByLabel('Công cụ tìm kiếm', { exact: true }).selectOption('bing');
  await page.getByRole('button', { name: 'Xóa dữ liệu duyệt web' }).click();
  await page.getByRole('switch', { name: /Cookie/ }).click();
  await page.getByRole('button', { name: 'Xóa', exact: true }).click();
  await page.getByText('Đã xóa dữ liệu bạn chọn.').waitFor();
  assert.deepEqual(await last(page, 'clearData'), { cookies: true, cache: true });
  assert.deepEqual(await saved(page, 'history'), []);
  assert.equal((await saved(page, 'state')).settings.engine, 'bing');
});
await test('iPad: dãy tab phía trên, không có thanh dưới', TABLET, async (page) => {
  await page.getByRole('tablist').waitFor();
  assert.equal(await page.getByRole('navigation', { name: 'Thanh công cụ' }).count(), 0);
  await page.getByText(/^Tin 1 /).first().waitFor();
  await shot(page, 'may-tinh-bang');
}, { platform: 'ios' });

const signIn = async (page: Page, password = 'mat-khau-de-thu'): Promise<void> => {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await page.getByLabel('Email').fill('an@example.com');
  await page.getByLabel('Mật khẩu WebCRM').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
};
await test('đăng nhập: dấu trang trên máy lên tài khoản; phiên được cất trong kho mã hóa', PHONE, async (page) => {
  await open(page, 'vatican.va');
  await page.getByLabel('Lưu dấu trang').click();
  await signIn(page);
  await page.getByText('Đã đồng bộ lúc').waitFor();
  await shot(page, 'tai-khoan');
  const secrets = await page.evaluate(() => (window as unknown as { secrets: Record<string, string> }).secrets);
  assert.match(secrets['sync']!, /an@example\.com/);
  assert.ok(!JSON.stringify(await page.evaluate(() => (window as unknown as { files: unknown }).files)).includes('refreshToken'));
});
await test('máy thứ hai: sai mật khẩu thì báo, đúng thì thấy ngay dấu trang ở trang chủ; đăng xuất vẫn còn', TABLET, async (page) => {
  await signIn(page, 'sai-mat-khau');
  await page.getByText('mật khẩu không đúng').waitFor();
  await page.getByLabel('Mật khẩu WebCRM').fill('mat-khau-de-thu');
  await shot(page, 'dang-nhap');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByText('1 dấu trang trên máy này').waitFor();
  await page.getByRole('button', { name: 'Đăng xuất' }).click();
  await page.getByRole('button', { name: 'Đóng' }).click();
  await page.getByRole('region', { name: 'Dấu trang' }).getByText('Trang vatican.va').waitFor();
  assert.equal(await page.evaluate(() => (window as unknown as { secrets: Record<string, unknown> }).secrets['sync']), null);
});
await test('máy chủ không trả lời thì báo và thử lại khi quay lại ứng dụng', PHONE, async (page) => {
  await signIn(page);
  await page.getByText('Đã đồng bộ lúc').waitFor();
  sync.fail = -1;
  await page.getByRole('button', { name: /Đồng bộ ngay/ }).click();
  await page.getByText('Không kết nối được tới máy chủ đồng bộ').waitFor();
  sync.fail = 0;
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 60_000; });
  await emit(page, { type: 'resume' });
  await page.getByText('Đã đồng bộ lúc').waitFor();
});

await browser.close();
sync.close();
server.close();
console.log(`${passed} đạt`);
