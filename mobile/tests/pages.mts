/**
 * Thử các chức năng làm việc với trang web: trợ lý AI, mật khẩu, chặn quảng cáo, DNS bảo mật, dịch trang.
 * Trang web chạy trong một tab Chromium khác, với đúng mã `agent` mà ứng dụng đưa vào trang.
 * Chạy: npm run mobile:build && node mobile/tests/pages.mts [thư mục lưu ảnh]. Cần mạng để lấy bộ ngôn ngữ trong lần đầu.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { GOOD_KEY } from '../../tests/support/fake-ai.mts';
import { ai, calls, emit, finish, last, open, PHONE, shot, test } from './fake-phone.mts';

interface Site { page: Page; seen: () => Promise<string[]> }
/** Mở địa chỉ trong ứng dụng, và trang thật của nó trong một khung Chromium nối với ứng dụng. */
async function visit(phone: Page, url: string, pages: Record<string, string>): Promise<Site> {
  await open(phone, url);
  const { id } = await last(phone, 'tabOpen');
  const { agent, page: inPage } = await last(phone, 'pageScripts') as { agent: string; page: string };
  const context = await phone.context().browser()!.newContext({ viewport: { width: 390, height: 600 }, hasTouch: true });
  const site = await context.newPage();
  await context.route('**/*', (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    const body = pages[pathname] ?? pages[hostname];
    return body === undefined ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'none'" }, body });
  });
  await site.exposeFunction('toPhone', (text: string) => emit(phone, { type: 'page', id, doc: JSON.parse(text).doc, origin: new URL(site.url()).origin, url: site.url(), text }));
  await site.addInitScript(() => { (window as any).webcrmPage = { postMessage: (text: string) => (window as any).toPhone(text) }; (window as any).line = (window as any).webcrmPage; });
  await site.addInitScript(agent);
  await site.addInitScript(inPage);
  await phone.exposeFunction('toSite', (_tab: string, text: string) => site.evaluate((t) => (window as any).line.onmessage?.({ data: t }), text).catch(() => undefined));
  phone.context().once('close', () => void context.close());
  const load = async (): Promise<void> => {
    await emit(phone, { type: 'tab', id, url: site.url(), title: await site.title(), loading: false, progress: 100, back: false, forward: false, error: null });
  };
  site.on('framenavigated', (frame) => { if (frame === site.mainFrame()) void emit(phone, { type: 'tab', id, url: frame.url(), title: '', loading: true, progress: 10, back: false, forward: false, error: null }).catch(() => undefined); });
  site.on('load', () => void load().catch(() => undefined));
  await site.goto(url);
  return { page: site, seen: () => site.evaluate(() => Object.keys(window).filter((k) => /webcrm/i.test(k))) };
}
const menu = async (page: Page, name: string): Promise<void> => {
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('complementary', { name: 'Menu' }).getByRole('button', { name, exact: true }).click();
};
const doc = (title: string, body: string, lang = 'vi'): string => `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>${title}</title>${body}`;
const secrets = (page: Page, name: string): Promise<any> => page.evaluate((n) => JSON.parse((window as any).secrets[n] ?? 'null'), name);

/* ---- Trợ lý AI ---- */
await test('trợ lý AI: nhập khóa, tóm tắt trang, câu trả lời hiện dần; khóa nằm trong kho mã hóa', PHONE, async (page) => {
  const site = await visit(page, 'https://bao.example/bai', { '/bai': doc('Bài báo', `<article>${'Đức Giáo hoàng nói về hòa bình. '.repeat(30)}</article>`) });
  assert.deepEqual(await site.seen(), []);
  await menu(page, 'Trợ lý AI');
  await page.getByRole('button', { name: 'Chọn dịch vụ AI' }).click();
  await page.getByLabel('Khóa API').fill('khoa-sai-123');
  await page.getByRole('button', { name: 'Lưu khóa' }).click();
  await page.getByText('Khóa không đúng').waitFor();
  await page.getByLabel('Khóa API').fill(GOOD_KEY);
  await page.getByRole('button', { name: 'Lưu khóa' }).click();
  await page.getByRole('button', { name: 'Tóm tắt trang này' }).click();
  await page.getByText('Kèm trang bao.example').waitFor();
  await page.locator('.answer b', { hasText: 'bạn' }).waitFor();
  await shot(page, 'tro-ly-ai');
  assert.match(JSON.stringify(ai.requests.at(-1)!.body), /Đức Giáo hoàng nói về hòa bình/);
  assert.equal((await secrets(page, 'ai')).keys.gemini, GOOD_KEY);
  assert.ok(!JSON.stringify(await page.evaluate(() => (window as any).files)).includes(GOOD_KEY));
});
await test('trợ lý AI chưa có khóa: chọn một AI thì trang chính thức mở trong tab mới', PHONE, async (page) => {
  await open(page, 'vatican.va');
  await menu(page, 'Trợ lý AI');
  for (const name of ['ChatGPT', 'Claude', 'Copilot', 'Gemini']) await page.getByRole('button', { name: `Mở ${name}` }).waitFor();
  await shot(page, 'chon-ai');
  await page.getByRole('button', { name: 'Mở Claude' }).click();
  assert.equal((await last(page, 'tabOpen'))['url'], 'https://claude.ai/');
});
await test('trợ lý AI dùng được Claude', PHONE, async (page) => {
  await open(page, 'vatican.va');
  await menu(page, 'Trợ lý AI');
  await page.getByRole('button', { name: 'Chọn dịch vụ AI' }).click();
  await page.getByLabel('Dịch vụ AI').selectOption('claude');
  await page.getByLabel('Khóa API').fill(GOOD_KEY);
  await page.getByRole('button', { name: 'Lưu khóa' }).click();
  await page.getByLabel('Câu hỏi cho trợ lý AI').fill('Chào');
  await page.getByRole('button', { name: 'Gửi câu hỏi' }).click();
  await page.locator('.answer b', { hasText: 'bạn' }).waitFor();
});

/* ---- Mật khẩu ---- */
const LOGIN = doc('Đăng nhập', '<form action="/trong"><input name="username"><input type="password" name="password"><button>Vào</button></form>');
const INSIDE = doc('Bên trong', '<p>Chào mừng bạn</p>');
await test('mật khẩu: hỏi lưu sau khi vào được, lần sau tự điền; trang khác không nhận được gì', PHONE, async (page) => {
  const { page: site } = await visit(page, 'https://dien-dan.example/vao', { '/vao': LOGIN, '/trong': INSIDE });
  await site.fill('[name=username]', 'an');
  await site.fill('[name=password]', 'Hoa-Binh-2027');
  await site.click('button');
  await page.getByRole('region', { name: 'Lưu mật khẩu' }).waitFor();
  await shot(page, 'luu-mat-khau');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  const { logins } = await secrets(page, 'passwords');
  assert.deepEqual(logins.map((l: any) => [l.origin, l.username, l.password]), [['https://dien-dan.example', 'an', 'Hoa-Binh-2027']]);
  await site.goto('https://dien-dan.example/vao');
  await site.waitForFunction(() => document.querySelector<HTMLInputElement>('[name=password]')!.value === 'Hoa-Binh-2027');
  assert.equal(await site.inputValue('[name=username]'), 'an');
  for (const other of ['https://lua-dao.example/vao', 'http://dien-dan.example/vao']) {
    await site.goto(other);
    await site.waitForTimeout(600);
    assert.equal(await site.inputValue('[name=password]'), '', other);
  }
});
await test('mật khẩu: hai tài khoản thì chọn; xem, tạo mật khẩu mạnh, xuất file phải mở khóa máy', PHONE, async (page) => {
  await menu(page, 'Cài đặt');
  await page.getByRole('button', { name: /Mật khẩu đã lưu/ }).click();
  for (const name of ['an', 'binh']) {
    await page.getByRole('button', { name: 'Thêm' }).click();
    await page.getByLabel('Trang web').fill('dien-dan.example');
    await page.getByLabel('Tên đăng nhập').fill(name);
    await page.getByRole('button', { name: 'Tạo mật khẩu mạnh' }).click();
    await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  }
  await page.getByRole('button', { name: /dien-dan\.example binh/ }).waitFor();
  await shot(page, 'mat-khau');
  await page.getByRole('button', { name: 'Xuất ra file .csv' }).click();
  await page.waitForTimeout(100);
  assert.equal((await calls(page, 'authenticate')).length, 1);
  assert.match(String((await last(page, 'exportFile'))['text']), /https:\/\/dien-dan\.example\/,an,/);
  const { logins } = await secrets(page, 'passwords');
  await page.getByRole('button', { name: 'Đóng' }).click();
  await page.getByRole('button', { name: 'Đóng' }).click();
  const { page: site } = await visit(page, 'https://dien-dan.example/vao', { '/vao': LOGIN });
  await site.waitForFunction(() => document.querySelector<HTMLInputElement>('[name=password]')!.value !== '');
  await site.click('[name=username]');
  await page.getByRole('region', { name: 'Điền mật khẩu' }).getByRole('button', { name: 'an', exact: true }).click();
  await site.waitForFunction((password) => document.querySelector<HTMLInputElement>('[name=password]')!.value === password, logins.find((l: any) => l.username === 'an').password);
  assert.equal(await site.inputValue('[name=username]'), 'an');
});

/* ---- Chặn quảng cáo ---- */
await test('quảng cáo bị ẩn dù trang cấm thẻ style, kể cả phần hiện sau; tắt được cho từng trang', PHONE, async (page) => {
  const { page: site } = await visit(page, 'https://tin.example/', { 'tin.example': doc('Tin', '<p id="bai">Bài viết</p><div class="adsbygoogle-box" id="qc">quảng cáo</div>') });
  await site.locator('#qc').waitFor({ state: 'hidden' });
  await site.evaluate(() => { const el = document.createElement('div'); el.id = 'ad-banner-1'; el.textContent = 'quảng cáo'; document.body.append(el); });
  await site.locator('#ad-banner-1').waitFor({ state: 'hidden' });
  assert.ok(await site.locator('#bai').isVisible());
  assert.deepEqual((await last(page, 'ads')), { on: true, allowed: [] });
  await menu(page, 'Đang chặn quảng cáo');
  assert.deepEqual((await last(page, 'ads')), { on: true, allowed: ['tin.example'] });
  await site.reload();
  await site.waitForTimeout(500);
  assert.ok(await site.locator('#qc').isVisible());
});

/* ---- DNS bảo mật ---- */
await test('trang bị mạng chặn tên: tự bật DNS bảo mật và mở lại; tên trong mạng nội bộ thì không hỏi ai', PHONE, async (page) => {
  await open(page, 'https://bi-chan.example');
  const { id } = await last(page, 'tabOpen');
  const fail = (url: string): Promise<void> => emit(page, { type: 'tab', id, url, title: '', loading: false, progress: 0, back: false, forward: false, error: { code: '-2', message: 'Không tìm thấy website này.' } });
  await open(page, 'http://may-in.local');
  await fail('http://may-in.local/');
  await page.getByText('Không tìm thấy website này').waitFor();
  assert.equal((await calls(page, 'lookup')).length, 0);
  await open(page, 'https://bi-chan.example');
  await fail('https://bi-chan.example/');
  await page.getByText('đang mở lại bằng DNS bảo mật').waitFor();
  assert.deepEqual(await last(page, 'dns'), { on: true });
  assert.equal((await calls(page, 'tabReload')).length, 1);
  await fail('https://bi-chan.example/');
  await page.getByText('Không tìm thấy website này').waitFor();
});

/* ---- Dịch trang ---- */
const ENGLISH = doc('News', '<h1>The Pope prays for peace</h1><p>Pope Leo invited everyone to pray for peace in the world during the general audience on Wednesday morning.</p><p>He greeted the <b>young people</b> who came from many countries.</p>', 'en');
await test('dịch trang tiếng Anh bằng bộ dịch thật, xem lại bản gốc', PHONE, async (page) => {
  page.setDefaultTimeout(60_000);
  const { page: site, seen } = await visit(page, 'https://news.example/', { 'news.example': ENGLISH });
  const bar = page.getByRole('region', { name: 'Dịch trang' });
  await bar.getByRole('button', { name: 'Dịch sang tiếng Việt' }).waitFor();
  await shot(page, 'hoi-dich');
  await bar.getByRole('button', { name: 'Dịch sang tiếng Việt' }).click();
  await bar.getByText('Đã dịch').waitFor();
  await shot(page, 'da-dich');
  const text = await site.locator('body').innerText();
  assert.match(text, /hòa bình/i, text);
  assert.equal(await site.locator('p b').count(), 1);
  assert.deepEqual((await seen()).filter((k) => k !== 'webcrmTranslator'), []);
  await bar.getByRole('button', { name: 'Xem bản gốc' }).click();
  await site.getByText('The Pope prays for peace').waitFor();
});

await finish();
