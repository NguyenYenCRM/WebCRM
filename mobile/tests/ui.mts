/**
 * Thử giao diện điện thoại trong Chromium với phần chạy trên máy được thay bằng bản giả.
 * Chạy: npm run mobile:build && node mobile/tests/ui.mts [thư mục lưu ảnh]
 * Phần thật (khung web, cookie, tải file) được thử trên máy giả lập Android và iPhone, xem .github/workflows/mobile.yml.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { calls, emit, finish, last, marks, open, PHONE, saved, shot, sync, TABLET, test } from './fake-phone.mts';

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
await test('tự cập nhật: tải ngầm, cài khi rời ứng dụng, không cài khi đang có tab riêng tư', PHONE, async (page) => {
  const name = 'WebCRM-99.0.0-Android.apk';
  await page.evaluate(({ name, sha256 }) => {
    Object.assign(window, { release: { tag_name: 'v99.0.0', body: 'Nhanh hơn', assets: [{ name, size: 10, digest: `sha256:${sha256}`, browser_download_url: `https://github.com/NguyenYenCRM/WebCRM/releases/download/v99.0.0/${name}` }] } });
  }, { name, sha256: 'a'.repeat(64) });
  const installs = () => page.evaluate(() => (window as unknown as { calls: { method: string; args: { asked: boolean } }[] }).calls.filter((c) => c.method === 'updateInstall').map((c) => c.args.asked));
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await page.getByRole('button', { name: /Kiểm tra ngay/ }).click();
  await page.getByRole('button', { name: 'Cập nhật ngay' }).waitFor();
  await shot(page, 'cap-nhat');
  await emit(page, { type: 'pause' });
  assert.deepEqual(await installs(), [false]);
  await page.getByRole('button', { name: 'Cập nhật ngay' }).click();
  assert.deepEqual(await installs(), [false, true]);
  await page.getByRole('button', { name: 'Đóng' }).click();
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Tab riêng tư' }).click();
  await emit(page, { type: 'pause' });
  assert.deepEqual(await installs(), [false, true]);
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

await finish();
