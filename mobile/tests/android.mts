/**
 * Thử bản Android thật trên máy giả lập đang mở. Cần `adb` và website thử (site-server.mjs) ở cổng 8123.
 * Chạy: node mobile/tests/android.mts <app-debug.apk> <app-release.apk> <thư mục lưu ảnh> <app-debug.apk của bản 99.0.0>
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { _android, type Page } from 'playwright-core';

const [debugApk, releaseApk, shots, newerApk] = process.argv.slice(2) as [string, string, string, string];
const APP = 'io.github.nguyenyencrm.webcrm';
const SITE = 'localhost:8123';
mkdirSync(shots, { recursive: true });
const adb = (...args: string[]): string => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 1e8 });
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const shot = (name: string): void => writeFileSync(`${shots}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
async function until<T>(what: string, check: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(check).catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Chờ quá lâu: ${what}`);
    await sleep(250);
  }
}
/** Chữ đang hiện trên màn hình theo cách hệ điều hành đọc, kể cả hộp thoại của Android. */
const screen = (): string => { adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); return adb('shell', 'cat', '/sdcard/ui.xml'); };
const tapText = async (text: string): Promise<void> => {
  const bounds = await until(`chữ "${text}"`, () => new RegExp(`text="${text}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, 'i').exec(screen()));
  const [x1, y1, x2, y2] = bounds.slice(1).map(Number) as [number, number, number, number];
  adb('shell', 'input', 'tap', String((x1 + x2) >> 1), String((y1 + y2) >> 1));
};

adb('reverse', 'tcp:8123', 'tcp:8123');
adb('install', '-r', debugApk);
let device = (await _android.devices())[0]!;
const start = (): void => { adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`); };
/** Playwright nối tới WebView không có giới hạn thời gian và nhớ luôn kết nối bị treo, nên quá 15 giây thì nối lại từ đầu. */
async function pages(): Promise<Page[]> {
  const connecting = device.webView({ pkg: APP }).then((view) => view.page());
  connecting.catch(() => undefined);
  const page = await Promise.race([connecting, sleep(15_000)]);
  if (page) return page.context().pages();
  console.log(`Kết nối tới WebView bị treo, nối lại. Màn hình đang có: ${[...screen().matchAll(/text="([^"]+)"/g)].slice(0, 20).map((m) => m[1]).join(' | ')}`);
  void device.close().catch(() => undefined);
  device = (await _android.devices())[0]!;
  throw new Error('Kết nối tới WebView bị treo');
}
const ui = (): Promise<Page> => until('giao diện', async () => (await pages()).find((p) => p.url().includes('appassets')), 40_000);
const site = (path: string): Promise<Page> => until(`trang ${path}`, async () => (await pages()).find((p) => p.url().endsWith(`${SITE}${path}`)));
/** Chạm bằng tay thật (qua hệ điều hành), nên nếu khung web che nhầm giao diện thì thử nghiệm sẽ hỏng. */
async function touch(page: Page, selector: string): Promise<void> {
  const at = await until(`chỗ chạm ${selector}`, () => page.evaluate((s) => {
    const box = document.querySelector(s)?.getBoundingClientRect();
    return box && box.width > 0 ? { x: box.x + box.width / 2, y: box.y + box.height / 2, dpr: devicePixelRatio } : null;
  }, selector));
  const offset = page.url().includes('appassets') ? { x: 0, y: 0 } : await (await ui()).evaluate(() => { const r = document.querySelector('.content')!.getBoundingClientRect(); return { x: r.x * devicePixelRatio, y: r.y * devicePixelRatio }; });
  adb('shell', 'input', 'tap', String(Math.round(at.x * at.dpr + offset.x)), String(Math.round(at.y * at.dpr + offset.y)));
}
const button = (label: string): string => `button[aria-label="${label}"]`;
const menu = async (label: string): Promise<void> => {
  const page = await ui();
  await touch(page, button('Menu'));
  await until(`mục ${label}`, () => page.getByRole('complementary', { name: 'Menu' }).isVisible());
  await page.getByRole('complementary', { name: 'Menu' }).getByRole('button', { name: label, exact: true }).click();
};
async function open(text: string): Promise<void> {
  const page = await ui();
  await touch(page, '.address input');
  await until('con trỏ ở thanh địa chỉ', () => page.evaluate(() => document.activeElement?.closest('.address') !== null));
  await sleep(400);
  // Gõ bằng phím của Android như người dùng thật, không chèn chữ qua Playwright.
  adb('shell', 'input', 'text', text);
  const typed = (): Promise<string> => page.locator('.address input').inputValue();
  await until('chữ vừa gõ', async () => (await typed()) === text, 5000).catch(async () => { throw new Error(`Gõ "${text}" nhưng thanh địa chỉ là "${await typed()}"`); });
  adb('shell', 'input', 'keyevent', 'ENTER');
}
const TABS = 'button[aria-label$="tab đang mở"]';
const tabCount = async (): Promise<number> => parseInt((await (await ui()).locator(TABS).getAttribute('aria-label'))!, 10);
let failed = 0;
let count = 0;
async function test(name: string, body: () => Promise<void>, ms = 100_000): Promise<void> {
  try {
    await Promise.race([body(), sleep(ms).then(() => { throw new Error(`Bước thử quá ${ms / 1000} giây`); })]);
    count++;
    console.log(`đạt  ${name}`);
  } catch (error) {
    failed++;
    console.log(`HỎNG ${name}\n`, error);
    shot(`hong-${failed}`);
    console.log('Chữ trên màn hình:', await Promise.resolve().then(() => [...screen().matchAll(/text="([^"]+)"/g)].slice(0, 25).map((m) => m[1]).join(' | ')).catch(String));
    const now = ui().then((page) => page.evaluate(() => `con trỏ ở ${document.activeElement?.outerHTML.slice(0, 120)}; chữ: ${document.body.innerText.slice(0, 400)}`));
    console.log('Giao diện lúc hỏng:', await Promise.race([now, sleep(20_000)]).catch(String));
  }
}

start();
await test('mở ứng dụng, trang chủ có tin thật và hình', async () => {
  const page = await ui();
  await until('bốn cột tin', async () => (await page.locator('.columns .card .article').count()) >= 16, 60_000)
    .catch(async () => { throw new Error(`Thiếu tin: ${JSON.stringify(await page.locator('.columns .card').allInnerTexts())}`); });
  const images = await until('hình của tin', () => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('.article img')].filter((i) => i.complete && i.naturalWidth > 0).length), 30_000);
  assert.ok(images > 0);
  await sleep(1500);
  shot('1-trang-chu');
});
await test('gõ địa chỉ, trang hiện đúng vùng; website không thấy cầu nối', async () => {
  await open(`${SITE}/ung-dung`);
  const page = await site('/ung-dung');
  assert.equal(await page.locator('#cau-noi').textContent(), 'cầu nối: undefined,undefined');
  const agent = await page.locator('#ua').textContent();
  assert.ok(agent!.includes('Chrome/') && !agent!.includes('wv') && !agent!.includes('Version/'), agent!);
});
await test('bấm liên kết, nút Quay lại của giao diện và của Android', async () => {
  await open(`${SITE}/a`);
  await touch(await site('/a'), 'a[href="/b"]');
  await site('/b');
  await touch(await ui(), button('Quay lại'));
  await sleep(500);
  await site('/a');
  await touch(await site('/a'), 'a[href="/b"]');
  await site('/b');
  adb('shell', 'input', 'keyevent', 'BACK');
  await site('/a');
  shot('2-trang-web');
});
await test('liên kết mở tab mới; Quay lại thì đóng tab đó', async () => {
  await touch(await site('/a'), 'a[target]');
  const page = await ui();
  await until('2 tab', () => page.locator(button('2 tab đang mở')).isVisible());
  await until('tab mới có địa chỉ', () => page.evaluate(() => document.querySelector<HTMLInputElement>('.address input')!.value.startsWith('localhost')));
  await touch(page, button('2 tab đang mở'));
  await sleep(800);
  shot('3-danh-sach-tab');
  await touch(page, button('Đóng'));
  await sleep(500);
  adb('shell', 'input', 'keyevent', 'BACK');
  await until('1 tab', () => page.locator(button('1 tab đang mở')).isVisible());
});
await test('cửa sổ tự bật lên bị chặn', async () => {
  await open(`${SITE}/tu-mo`);
  const before = await tabCount();
  const page = await site('/tu-mo');
  await sleep(1500);
  assert.equal(await page.title(), 'Bị chặn');
  assert.equal(await tabCount(), before);
});
await test('hộp thoại của trang', async () => {
  await open(`${SITE}/a`);
  await touch(await site('/a'), 'button');
  await until('Xin chào', () => screen().includes('Xin chào'));
  await tapText('OK');
  // Hộp thoại đang đóng vẫn nhận chạm, nên bước nhấn giữ phía sau sẽ bị nuốt mất.
  await until('hộp thoại đóng hẳn', () => !screen().includes('Xin chào'));
});
await test('nhấn giữ liên kết để mở tab mới', async () => {
  const before = await tabCount();
  const page = await site('/a');
  const box = await page.evaluate(() => { const r = document.querySelector('a')!.getBoundingClientRect(); return { x: (r.x + 60) * devicePixelRatio, y: (r.y + r.height / 2) * devicePixelRatio }; });
  const top = await (await ui()).evaluate(() => document.querySelector('.content')!.getBoundingClientRect().y * devicePixelRatio);
  const at = [String(Math.round(box.x)), String(Math.round(box.y + top))] as const;
  adb('shell', 'input', 'swipe', ...at, ...at, '1200');
  await tapText('Mở trong tab mới');
  await until('thêm một tab', async () => (await tabCount()) === before + 1);
});
await test('tải file vào thư mục Download', async () => {
  await touch(await site('/a'), 'a[href="/file"]');
  await until('file trên máy', () => /300000 .*thu-tai.*\.bin/.test(adb('shell', 'ls -l /sdcard/Download/ | cat')), 40_000);
  const page = await ui();
  await menu('Tải xuống');
  await page.getByText(/Đã xong/).waitFor();
  shot('4-tai-xuong');
  await touch(page, button('Đóng'));
});
await test('tìm trong trang', async () => {
  await menu('Tìm trong trang');
  const page = await ui();
  await page.locator('.find-bar input').fill('các con');
  await page.getByText('1/1').waitFor();
  adb('shell', 'input', 'keyevent', 'BACK');
  await sleep(300);
  if (await page.locator('.find-bar').isVisible()) adb('shell', 'input', 'keyevent', 'BACK');
  await page.locator('.find-bar').waitFor({ state: 'detached' });
});
const panel = async (name: string): Promise<void> => { await (await ui()).getByRole('region', { name }).waitFor({ timeout: 20_000 }); };
await test('quảng cáo: file không tải, hộp bị ẩn; tắt cho một trang thì hiện lại', async () => {
  await open(`${SITE}/quang-cao`);
  const result = async (text: string): Promise<void> => { await until(text, async () => (await (await site('/quang-cao')).locator('#kq').textContent()) === text); };
  await result('File quảng cáo bị chặn');
  const page = await site('/quang-cao');
  await until('hộp quảng cáo bị ẩn', async () => !(await page.locator('.adsbygoogle-box').isVisible()));
  shot('14-chan-quang-cao');
  await menu('Đang chặn quảng cáo');
  await result('File quảng cáo đã tải');
  assert.ok(await (await site('/quang-cao')).locator('.adsbygoogle-box').isVisible());
  await menu('Chặn quảng cáo');
  await result('File quảng cáo bị chặn');
});
const PASSWORD = '[name=password]';
await test('mật khẩu: hỏi lưu sau khi vào trang', async () => {
  await open(`${SITE}/dang-nhap`);
  const page = await site('/dang-nhap');
  await touch(page, '[name=username]');
  await sleep(500);
  adb('shell', 'input', 'text', 'an');
  await page.locator(PASSWORD).focus();
  adb('shell', 'input', 'text', 'HoaBinh2027');
  await until('chữ trong ô mật khẩu', async () => (await page.locator(PASSWORD).inputValue()) === 'HoaBinh2027');
  adb('shell', 'input', 'keyevent', 'ENTER');
  await site('/da-vao');
  await panel('Lưu mật khẩu');
  await sleep(500);
  shot('15-luu-mat-khau');
  await touch(await ui(), '.page-bar .main');
  await (await ui()).getByRole('region', { name: 'Lưu mật khẩu' }).waitFor({ state: 'detached', timeout: 10_000 });
  await sleep(500);
  const typing = await (await ui()).evaluate(() => document.querySelector('.bottom-bar, nav') === null);
  assert.equal(typing, false, 'Chạm Lưu không được làm thanh địa chỉ nhận con trỏ');
});
await test('trợ lý AI gọi được máy chủ thật; khóa sai thì báo', async () => {
  await menu('Trợ lý AI');
  const page = await ui();
  await page.getByRole('button', { name: 'Chọn dịch vụ AI' }).click();
  await page.getByLabel('Khóa API').fill('khoa-thu-khong-dung');
  await page.getByRole('button', { name: 'Lưu khóa' }).click();
  await page.getByText('Khóa không đúng').waitFor({ timeout: 30_000 });
  shot('16-tro-ly-ai');
  adb('shell', 'input', 'keyevent', 'BACK');
  await sleep(500);
  if (await page.getByRole('dialog').first().isVisible()) adb('shell', 'input', 'keyevent', 'BACK');
  await page.getByRole('dialog').first().waitFor({ state: 'detached' });
});
await test('dịch trang tiếng Anh: tải bộ ngôn ngữ, dịch ngay trên máy, xem lại bản gốc', async () => {
  await open(`${SITE}/tieng-anh`);
  const page = await site('/tieng-anh');
  await panel('Dịch trang');
  await (await ui()).getByRole('button', { name: 'Dịch sang tiếng Việt' }).click();
  await until('bản dịch', async () => /hòa bình/i.test((await page.locator('#tin').textContent())!), 200_000);
  shot('17-dich-trang');
  await (await ui()).getByRole('button', { name: 'Xem bản gốc' }).click();
  await until('bản gốc', async () => (await page.locator('#tin').textContent())!.startsWith('Pope Leo'));
}, 240_000);
await test('tab riêng tư có cookie riêng và cookie mất khi đóng', async () => {
  const title = async (): Promise<string> => { const list = (await pages()).filter((p) => p.url().endsWith('/cookie')); return (await Promise.all(list.map((p) => p.title()))).join('|'); };
  await open(`${SITE}/cookie`);
  await until('lần đầu', async () => (await title()) === 'Chưa có cookie');
  await touch(await ui(), button('Tải lại'));
  await until('lần hai', async () => (await title()) === 'Đã có cookie');
  for (const time of ['một', 'hai']) {
    await menu('Tab riêng tư');
    await (await ui()).getByRole('heading', { name: 'Tab riêng tư' }).waitFor();
    if (time === 'một') { await sleep(500); shot('5-rieng-tu'); }
    await open(`${SITE}/cookie`);
    await until(`riêng tư lần ${time}`, async () => (await title()).split('|').sort().join('|') === 'Chưa có cookie|Đã có cookie');
    await touch(await ui(), TABS);
    const page = await ui();
    await page.getByRole('button', { name: 'Riêng tư (1)' }).waitFor();
    await page.getByLabel('Đóng tab Chưa có cookie').click();
    await sleep(700);
    if (await page.locator('.panel').isVisible()) await touch(page, button('Đóng'));
  }
});
await test('trang người lớn bị chặn, kể cả khi trang tốt tự chuyển sang; Quay lại về trang cũ', async () => {
  const page = await ui();
  const heading = page.getByRole('heading', { name: 'Trang này đã bị chặn' });
  await open(`${SITE}/a`);
  await touch(await site('/a'), 'a[href="/chuyen"]');
  await heading.waitFor();
  shot('13-trang-bi-chan');
  await touch(page, button('Quay lại'));
  await heading.waitFor({ state: 'detached' });
  // Thanh địa chỉ chỉ hiện tên miền, nên chạm vào liên kết để chắc trang A đang hiện và dùng được.
  await until('địa chỉ của trang A', () => page.evaluate(() => document.querySelector<HTMLInputElement>('.address input')!.value.startsWith('localhost')));
  await touch(await site('/a'), 'a[href="/b"]');
  await site('/b');
  await open('pornhub.com');
  await heading.waitFor();
  assert.ok(!(await pages()).some((p) => /xnxx|pornhub/.test(p.url())));
  await touch(page, button('Quay lại'));
  await heading.waitFor({ state: 'detached' });
});
await test('trang lỗi khi tên miền không có', async () => {
  await open('khong-co-trang-nay-webcrm.vn');
  await (await ui()).getByText('Không tìm thấy website này').waitFor({ timeout: 20_000 });
  shot('6-trang-loi');
});
await test('ứng dụng khác nhờ mở địa chỉ; tắt hẳn rồi mở lại thì các tab còn nguyên', async () => {
  adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `http://${SITE}/b`, APP);
  await site('/b');
  await sleep(1500);
  const before = await tabCount();
  assert.ok(before > 1);
  adb('shell', 'input', 'keyevent', 'HOME');
  await sleep(1000);
  adb('shell', 'am', 'force-stop', APP);
  await sleep(1000);
  start();
  await site('/b');
  const page = await ui();
  await until('đủ tab', async () => (await tabCount()) === before);
  await menu('Lịch sử');
  await page.getByText('Trang B').first().waitFor();
  assert.equal(await page.getByText('khong-co-trang-nay').count(), 0);
  shot('7-lich-su');
  await touch(page, button('Đóng'));
});
await test('mật khẩu còn sau khi tắt hẳn ứng dụng và tự điền; trên đĩa không có chữ thường', async () => {
  await open(`${SITE}/dang-nhap`);
  const page = await site('/dang-nhap');
  await until('mật khẩu được điền', async () => (await page.locator(PASSWORD).inputValue()) === 'HoaBinh2027');
  assert.equal(await page.locator('[name=username]').inputValue(), 'an');
  const files = adb('shell', `run-as ${APP} ls files`);
  assert.match(files, /bi-mat-passwords\.bin/);
  assert.equal(adb('shell', `run-as ${APP} grep -rl HoaBinh2027 files || true`).trim(), '');
});
await test('DNS bảo mật: trang thật mở được qua proxy trong ứng dụng, website trên máy vẫn mở được', async () => {
  await menu('Cài đặt');
  await (await ui()).getByLabel('Trang bị mạng chặn tên').selectOption('always');
  await touch(await ui(), button('Đóng'));
  await open('example.com');
  const title = await until('example.com', async () => { const page = (await pages()).find((p) => /example\.com/.test(p.url())); return page && (await page.title()); }, 40_000);
  assert.equal(title, 'Example Domain');
  await open(`${SITE}/b`);
  await site('/b');
  await menu('Cài đặt');
  await (await ui()).getByLabel('Trang bị mạng chặn tên').selectOption('auto');
  await touch(await ui(), button('Đóng'));
});
await test('website thật và bàn phím', async () => {
  await open('vi.wikipedia.org');
  await until('Wikipedia', async () => (await pages()).some((p) => /wikipedia\.org\/wiki/.test(p.url())), 40_000);
  await sleep(4000);
  shot('8-wikipedia');
  await menu('Cài đặt');
  await sleep(600);
  shot('9-cai-dat');
  await touch(await ui(), button('Đóng'));
});
await test('màn hình máy tính bảng', async () => {
  adb('shell', 'wm', 'size', '1600x2560');
  adb('shell', 'wm', 'density', '240');
  adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
  adb('shell', 'settings', 'put', 'system', 'user_rotation', '1');
  await sleep(3000);
  const page = await ui();
  await page.getByRole('tablist').waitFor();
  await sleep(1500);
  shot('10-may-tinh-bang-web');
  await touch(page, button('Trang chủ'));
  await sleep(4000);
  shot('11-may-tinh-bang');
  for (const what of ['size', 'density']) adb('shell', 'wm', what, 'reset');
  adb('shell', 'settings', 'put', 'system', 'user_rotation', '0');
});
const installedVersion = (): string => /versionName=(\S+)/.exec(adb('shell', 'dumpsys', 'package', APP))![1]!;
await test('tự cập nhật: tải bản mới, cài ngầm sau khi rời ứng dụng, mở lại vẫn còn tab', async () => {
  const apk = readFileSync(newerApk);
  const sha256 = createHash('sha256').update(apk).digest('hex');
  createServer((_req, res) => res.writeHead(200, { 'Content-Length': apk.length }).end(apk)).listen(8124, '127.0.0.1').unref();
  adb('reverse', 'tcp:8124', 'tcp:8124');
  // Màn hình vừa đổi cỡ ở bước trước nên không chạm theo tọa độ; nhờ Android mở trang.
  adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `http://${SITE}/b`, APP);
  await site('/b');
  const call = async (method: string, args: object): Promise<unknown> => (await ui()).evaluate(({ method, args }) => new Promise((done) => {
    const port = window.webcrmPort!;
    const before = port.onmessage;
    port.onmessage = (event) => {
      const message = JSON.parse(event.data) as { id?: number; result?: unknown; error?: string };
      if (message.id !== 999_999) return before?.(event);
      port.onmessage = before;
      done(message.error ?? message.result);
    };
    port.postMessage(JSON.stringify({ id: 999_999, method, args }));
  }), { method, args });
  const url = 'http://localhost:8124/webcrm.apk';
  assert.match(String(await call('updateFetch', { url, size: apk.length, sha256: 'a'.repeat(64) })), /không khớp/);
  assert.equal(await call('updateFetch', { url, size: apk.length, sha256 }), true);
  const before = installedVersion();
  // Người dùng chưa cho phép cài ứng dụng: rời đi thì không có gì được hẹn.
  const jobs = (): boolean => adb('shell', 'dumpsys', 'jobscheduler', APP).includes(`${APP}/.UpdateJob`);
  adb('shell', 'appops', 'set', APP, 'REQUEST_INSTALL_PACKAGES', 'deny');
  await call('updateInstall', { sha256, asked: false });
  assert.ok(!jobs(), 'chưa được phép mà đã hẹn cài');
  adb('shell', 'appops', 'set', APP, 'REQUEST_INSTALL_PACKAGES', 'allow');
  adb('shell', 'input', 'keyevent', 'HOME');
  await sleep(1500);
  await call('updateInstall', { sha256, asked: false });
  await until('việc cài được hẹn', jobs);
  assert.equal(installedVersion(), before);
  adb('shell', 'cmd', 'jobscheduler', 'run', '-f', APP, '1');
  await until('bản 99.0.0', () => installedVersion() === '99.0.0', 40_000);
  await sleep(2000);
  start();
  await site('/b');
  shot('13-sau-cap-nhat');
});
await Promise.race([device.close(), sleep(5000)]);

await test('bản phát hành (.apk gửi cho người dùng) mở được và vào được website', async () => {
  adb('uninstall', APP);
  adb('install', releaseApk);
  adb('logcat', '-c');
  adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', 'https://example.com/', APP);
  await until('Example Domain', () => screen().includes('Example Domain'), 40_000);
  shot('12-ban-phat-hanh');
  // Công cụ uiautomator của Android đôi khi tự sập và cũng ghi FATAL, nên in ra hết nhưng chỉ tính lỗi của WebCRM.
  const crashes = adb('logcat', '-d', 'AndroidRuntime:E', '*:S');
  if (crashes.includes('FATAL')) console.log(crashes);
  assert.ok(!crashes.includes(`Process: ${APP}`), 'WebCRM bị sập, xem nhật ký phía trên');
});
if (failed > 0) console.log(adb('logcat', '-d', 'AndroidRuntime:E', 'chromium:E', '*:S').split('\n').slice(-200).join('\n'));
console.log(`${count} đạt, ${failed} hỏng`);
process.exit(failed > 0 ? 1 : 0);
