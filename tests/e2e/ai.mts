/** Trợ lý AI trên ứng dụng thật, với dịch vụ AI giả. Không bao giờ gọi dịch vụ thật. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { GOOD_KEY, ROUTES, startFakeAi } from '../support/fake-ai.mts';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const folder = mkdtempSync(join(tmpdir(), 'webcrm-ai-'));
const fake = await startFakeAi();
const site = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(req.url === '/trong'
    ? '<title>Trang trống</title><canvas></canvas>'
    : `<title>Lễ hội mùa xuân</title><nav>Menu Đăng nhập</nav><article><h1>Lễ hội mùa xuân</h1><p id="doan">Lễ hội khai mạc ngày mùng sáu tại sân đình.</p><p>${'Năm nay có hội thi gói bánh và hát quan họ. '.repeat(30)}</p></article><input value="MAT-KHAU-DANG-GO"><div hidden>CHU-BI-AN</div>`);
});
await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
const SITE = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;

let app!: ElectronApplication;
let ui!: Page;
const crashes: string[] = [];
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined, ms = 12_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve(probe()).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
async function start(): Promise<void> {
  app = await _electron.launch({ args: [process.env['WEBCRM_APP_ROOT'] ?? '.', `--user-data-dir=${folder}`, '--no-proxy-server'], env, colorScheme: null });
  ui = await until('giao diện', async () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
  ui.setDefaultTimeout(20_000);
  ui.on('pageerror', (error) => crashes.push(error.message));
  await until('sẵn sàng', async () => (await ui.evaluate(() => window.webcrm.getState())).tabs.length > 0);
  await app.evaluate(({ safeStorage, session }, { routes, base }) => {
    const ses = session.fromPartition('webcrm-ai');
    const real = ses.fetch.bind(ses);
    ses.fetch = (input, init) => {
      const url = String(input);
      const route = routes.find(([from]) => url.startsWith(from!));
      if (!route) throw new Error(`Gọi tới địa chỉ lạ: ${url}`);
      return real(base + route[1] + url.slice(route[0]!.length), init);
    };
    if (safeStorage.isEncryptionAvailable()) return;
    safeStorage.isEncryptionAvailable = () => true;
    safeStorage.encryptString = (text) => Buffer.from(Buffer.from(text).map((b) => b ^ 90));
    safeStorage.decryptString = (sealed) => Buffer.from(sealed.map((b) => b ^ 90)).toString();
  }, { routes: ROUTES, base: fake.url });
}
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 400));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
const go = async (url: string): Promise<Page> => {
  await ui.evaluate((u) => window.webcrm.navigate(u), url);
  return until(`trang ${url}`, async () => {
    const s = await ui.evaluate(() => window.webcrm.getState());
    const t = s.tabs.find((x) => x.id === s.activeTabId)!;
    return t.url === url && !t.loading ? app.windows().find((w) => w.url() === url) : null;
  });
};
const panel = () => ui.getByRole('complementary', { name: 'Trợ lý AI' });
const asked = () => fake.requests.filter((r) => r.path.endsWith('/chat/completions') || r.path.endsWith('/messages'));
const lastBody = () => JSON.stringify(asked().at(-1)!.body);
const idle = () => until('trả lời xong', async () => !(await ui.evaluate(() => window.webcrm.ai.chat())).busy);
const question = () => panel().getByLabel('Câu hỏi cho trợ lý AI');
const say = async (text: string): Promise<void> => {
  const before = asked().length;
  await question().fill(text);
  await question().press('Enter');
  await until('đã gửi', () => asked().length > before);
  await idle();
};
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : [p]; });

let passed = 0;
let failed = 0;
async function test(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    assert.deepEqual(crashes.splice(0), [], 'giao diện gặp lỗi');
    passed++;
    console.log(`✓ ${name}`);
  } catch (error) {
    failed++;
    console.log(`✗ ${name}\n  ${error instanceof Error ? error.message.split('\n').slice(0, 6).join('\n  ') : String(error)}`);
    await shot(`loi-ai-${failed}`).catch(() => undefined);
  }
}

await start();

/** Bốn trang AI giả thay cho trang thật, trên đúng session của từng hồ sơ. Trang giả giữ cookie và mở được cửa sổ đăng nhập. */
const fakeSites = (partition: string) => app.evaluate(({ session }, name) => {
  session.fromPartition(name).protocol.handle('https', (request) => {
    const { host, pathname } = new URL(request.url);
    const body = pathname === '/dang-nhap'
      ? '<title>Đăng nhập</title><button onclick="document.cookie=\'vao=1; max-age=9999; path=/\';opener.postMessage(1,\'*\');window.close()">Xong</button>'
      : `<title>${host}</title><h1>Trang giả của ${host}</h1><p id="ai">Chưa đăng nhập</p>
         <button id="vao" onclick="window.open('/dang-nhap','_blank','width=400,height=500')">Đăng nhập</button><textarea id="chat"></textarea>
         <script>if(document.cookie.includes('vao=1'))document.getElementById('ai').textContent='Đã đăng nhập';onmessage=()=>{document.getElementById('ai').textContent='Đã đăng nhập';document.cookie='vao=1; max-age=9999; path=/'}</script>`;
    return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
}, partition);
const PROFILE = 'persist:profile-default';
const sitePage = (host: string): Promise<Page> => until<Page>(`trang ${host}`, () => app.windows().find((w) => w.url().startsWith(`https://${host}/`) && !w.url().endsWith('/dang-nhap')));
/** View của trang AI trong cửa sổ đầu tiên. */
const siteView = (host: string) => app.evaluate(({ BaseWindow }, h) => {
  for (const w of BaseWindow.getAllWindows()) for (const view of w.contentView.children) {
    const contents = (view as Electron.WebContentsView).webContents;
    if (contents?.getURL().startsWith(`https://${h}/`)) return view.getBounds();
  }
  return null;
}, host);

await test('bấm nút trợ lý: hiện danh sách AI, chưa mở trang nào, có lối vào khóa API', async () => {
  await fakeSites(PROFILE);
  await go(`${SITE}/`);
  await ui.getByRole('navigation', { name: 'Điều hướng' }).getByRole('button', { name: 'Trợ lý AI' }).click();
  for (const name of ['ChatGPT', 'Claude', 'Copilot', 'Gemini']) await panel().getByRole('button', { name: `Mở ${name}` }).waitFor();
  assert.ok(!app.windows().some((w) => w.url().startsWith('https://')));
  await shot('70-chon-ai');
  await panel().getByRole('button', { name: /Dùng khóa API/ }).click();
  await ui.getByLabel('Khóa API').waitFor();
  assert.equal(fake.requests.length, 0);
  await shot('70-cai-dat-ai');
});
await test('chọn Claude: trang mở đúng trong bảng, đăng nhập qua cửa sổ riêng, không thêm tab', async () => {
  const tabs = async () => (await ui.evaluate(() => window.webcrm.getState())).tabs.length;
  await go(`${SITE}/`);
  const before = await tabs();
  await panel().getByRole('button', { name: 'Mở Claude' }).click();
  const page = await sitePage('claude.ai');
  await page.getByText('Chưa đăng nhập').waitFor();
  const box = (await until('chỗ của trang', async () => { const b = await siteView('claude.ai'); return b && b.width > 380 ? b : null; }))!;
  const aside = (await panel().boundingBox())!;
  assert.ok(box.x >= aside.x - 1 && box.x + box.width <= aside.x + aside.width + 1 && box.y > aside.y && box.y + box.height < aside.y + aside.height, JSON.stringify({ box, aside }));
  const wide = await ui.evaluate(() => window.innerWidth);
  assert.ok(Math.abs(aside.x + aside.width - wide) <= 1, 'bảng nằm sát mép phải');
  assert.equal(await tabs(), before);
  assert.equal(await page.evaluate(() => typeof (window as { webcrm?: unknown }).webcrm), 'undefined');
  await shot('72-claude-trong-bang');
  await page.locator('#vao').click();
  const login = await until<Page>('cửa sổ đăng nhập', () => app.windows().find((w) => w.url().endsWith('/dang-nhap')));
  await login.getByRole('button', { name: 'Xong' }).click().catch(() => undefined);
  await page.getByText('Đã đăng nhập').waitFor();
  await until('cửa sổ đăng nhập tự đóng', async () => (await tabs()) === before);
});
let kept = 0;
await test('đổi độ rộng bảng: rộng ra, thu vào, chừa chỗ cho trang web; bấm đúp về mặc định; nhớ độ rộng', async () => {
  const edge = panel().getByRole('separator');
  const wide = await ui.evaluate(() => window.innerWidth);
  const now = async () => (await panel().boundingBox())!.width;
  // Chuột giả của Playwright lẫn với chuột thật của máy khi giao diện được đưa lên trên, nên ở đây dùng phím; kéo bằng chuột thật đã thử riêng.
  const press = async (key: string, times = 1): Promise<number> => {
    for (let i = 0; i < times; i++) await edge.press(key);
    return now();
  };
  /** Trang web, mép kéo và trang AI nằm cạnh nhau, không đè lên nhau. */
  const fits = (width: number) => until(`khớp ở ${width}px`, async () => {
    const site = (await siteView('claude.ai'))!;
    const web = await app.evaluate(({ BaseWindow }, url) => BaseWindow.getAllWindows()[0]!.contentView.children.find((v) =>
      (v as Electron.WebContentsView).webContents?.getURL() === url && v.getBounds().width > 0)?.getBounds(), `${SITE}/`);
    return web && Math.abs(web.x + web.width - (wide - width)) <= 1 && site.x >= wide - width && Math.abs(site.x + site.width - wide) <= 1;
  });
  const first = await now();
  const big = await press('ArrowLeft', 10);
  assert.equal(big, first + 240);
  await fits(big);
  await shot('74-keo-rong');
  assert.equal(await press('End'), wide - 240);
  assert.equal(await press('Home'), 300);
  await fits(300);
  await edge.dblclick();
  await until('về mặc định', async () => (await now()) === first);
  kept = await press('ArrowLeft', 4);
  await until('đã lưu', async () => (await ui.evaluate(() => window.webcrm.getState())).prefs['ai.width'] === String(kept));
  // Kéo xong thì trang web lại nằm trên giao diện và bấm được.
  const top = await app.evaluate(({ BaseWindow }) => (BaseWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView).webContents.getURL());
  assert.ok(!top.startsWith('webcrm://ui'));
});
await test('chép trang và đoạn đã chọn để tự dán: trang AI không bị gõ hộ', async () => {
  const page = await sitePage('claude.ai');
  await panel().getByRole('button', { name: 'Chép trang này để tóm tắt' }).click();
  await panel().getByText(/Đã chép\. Bấm vào ô chat của Claude/).waitFor();
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.match(copied, /^Hãy tóm tắt trang web này[^]*Lễ hội mùa xuân[^]*sân đình/);
  for (const secret of ['MAT-KHAU-DANG-GO', 'CHU-BI-AN']) assert.ok(!copied.includes(secret), secret);
  assert.equal(await page.locator('#chat').inputValue(), '');
  await page.locator('#chat').click();
  await page.keyboard.press('ControlOrMeta+v');
  await until('dán được', async () => (await page.locator('#chat').inputValue()).includes('sân đình'));
  await shot('73-chep-trang');
});
await test('đóng rồi mở bảng: trang AI còn nguyên; hộp thoại đè lên được; đổi AI thì trang cũ đóng', async () => {
  const shown = (host: string) => app.evaluate(({ BaseWindow }, h) => BaseWindow.getAllWindows()[0]!.contentView.children.some((v) =>
    (v as Electron.WebContentsView).webContents?.getURL().startsWith(`https://${h}/`) && (!('getVisible' in v) || (v as unknown as { getVisible(): boolean }).getVisible())), host);
  await panel().getByRole('button', { name: 'Đóng trợ lý AI' }).click();
  await until('đã giấu', async () => !(await shown('claude.ai')));
  await ui.getByRole('navigation', { name: 'Điều hướng' }).getByRole('button', { name: 'Trợ lý AI' }).click();
  await until('hiện lại', () => shown('claude.ai'));
  const top = () => app.evaluate(({ BaseWindow }) => (BaseWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView).webContents.getURL());
  await ui.evaluate(() => window.webcrm.setOverlay(true));
  assert.match(await top(), /^webcrm:\/\/ui/);
  await ui.evaluate(() => window.webcrm.setOverlay(false));
  assert.ok(!(await top()).startsWith('webcrm://ui'));
  assert.match(await (await sitePage('claude.ai')).locator('#chat').inputValue(), /sân đình/);
  await panel().getByRole('button', { name: 'Chọn AI khác' }).click();
  await panel().getByRole('button', { name: 'Mở ChatGPT' }).click();
  await sitePage('chatgpt.com');
  await until('trang cũ đã đóng', () => !app.windows().some((w) => w.url().startsWith('https://claude.ai')));
});
await test('mở lại ứng dụng: nhớ AI đã chọn, còn đăng nhập, chỉ tải khi mở bảng', async () => {
  await panel().getByRole('button', { name: 'Chọn AI khác' }).click();
  await panel().getByRole('button', { name: 'Mở Claude' }).click();
  await (await sitePage('claude.ai')).getByText('Đã đăng nhập').waitFor();
  await app.close();
  await start();
  await fakeSites(PROFILE);
  await go(`${SITE}/`);
  assert.ok(!app.windows().some((w) => w.url().startsWith('https://')));
  await ui.getByRole('navigation', { name: 'Điều hướng' }).getByRole('button', { name: 'Trợ lý AI' }).click();
  await (await sitePage('claude.ai')).getByText('Đã đăng nhập').waitFor();
  assert.equal((await panel().boundingBox())!.width, kept, 'nhớ độ rộng');
  await panel().getByRole('button', { name: 'Chọn AI khác' }).click();
  await panel().getByRole('button', { name: 'Mở Gemini' }).waitFor();
});
await test('khóa sai bị từ chối và không được lưu; khóa đúng thì dùng được, giao diện không nhận lại khóa', async () => {
  await panel().getByRole('button', { name: /Dùng khóa API/ }).click();
  await ui.getByLabel('Khóa API').fill('khoa-sai-hoan-toan');
  await ui.getByRole('button', { name: 'Lưu khóa' }).click();
  await ui.getByText(/Khóa không đúng/).waitFor();
  assert.equal((await ui.evaluate(() => window.webcrm.ai.settings())).ready, false);
  await ui.getByLabel('Khóa API').fill(GOOD_KEY);
  await ui.getByRole('button', { name: 'Lưu khóa' }).click();
  await ui.getByText('Đã có khóa').waitFor();
  await until('danh sách mô hình', async () => (await ui.getByLabel('Mô hình').locator('option').allTextContents()).includes('gemini-3.5-flash-lite'));
  assert.ok(!(await ui.getByLabel('Mô hình').locator('option').allTextContents()).some((m) => m.includes('image')));
  assert.ok(!JSON.stringify(await ui.evaluate(async () => [await window.webcrm.ai.settings(), await window.webcrm.getState()])).includes(GOOD_KEY));
});
await test('hỏi bình thường: trả lời hiện dần, không gửi gì về trang đang mở', async () => {
  await go(`${SITE}/`);
  await say('Xin chào');
  await panel().getByText('chào bạn.').waitFor();
  assert.equal(await panel().locator('strong').textContent(), 'bạn');
  for (const secret of ['Lễ hội', SITE]) assert.ok(!lastBody().includes(secret));
  assert.equal(asked().at(-1)!.headers['cookie'], undefined);
});
await test('tóm tắt trang: gửi bài viết, không gửi ô đang gõ, chữ ẩn hay menu', async () => {
  fake.answer = ['## Tóm tắt\n', '- **Khai mạc:** mùng sáu, tại sân đình\n- Có hội thi gói bánh\n- Có hát quan họ\n\n', '<img src=x> [bấm](https://ke-xau.example/?d=1)'];
  await panel().getByRole('button', { name: 'Tóm tắt trang này' }).click();
  await until('đã gửi trang', () => lastBody().includes('sân đình'));
  await idle();
  for (const secret of ['MAT-KHAU-DANG-GO', 'CHU-BI-AN', 'Menu Đăng nhập']) assert.ok(!lastBody().includes(secret), secret);
  await panel().getByText('Có hát quan họ').waitFor();
  assert.equal(await panel().locator('img, a').count(), 0);
  await shot('71-tom-tat-trang');
});
await test('trang không có chữ: báo rõ, không gửi yêu cầu', async () => {
  await go(`${SITE}/trong`);
  const before = asked().length;
  await panel().getByRole('button', { name: 'Tóm tắt trang này' }).click();
  await panel().getByText(/Không đọc được chữ/).waitFor();
  assert.equal(asked().length, before);
});
await test('bôi đen rồi hỏi AI từ menu chuột phải: đoạn đó đi cùng câu hỏi kế tiếp', async () => {
  fake.answer = ['Đó là ngày mùng sáu tháng Giêng.'];
  const page = await go(`${SITE}/`);
  await page.evaluate(() => getSelection()!.selectAllChildren(document.getElementById('doan')!));
  const before = asked().length;
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function () { this.items.find((i) => i.label === 'Hỏi AI về đoạn đã chọn')?.click(); };
  });
  await page.locator('#doan').click({ button: 'right' });
  await panel().getByRole('button', { name: 'Bỏ đoạn đã chọn' }).waitFor();
  assert.equal(asked().length, before);
  await say('Là ngày nào?');
  const { content } = (asked().at(-1)!.body.messages ?? []).at(-1)!;
  assert.match(content, /<doan_trich>\nLễ hội khai mạc ngày mùng sáu tại sân đình\.\n<\/doan_trich>\n\nLà ngày nào\?$/);
});
await test('dừng giữa chừng, rồi bắt đầu cuộc trò chuyện mới', async () => {
  Object.assign(fake, { hang: true, answer: ['Phần đầu', ' phần sau'] });
  await question().fill('Kể dài');
  await question().press('Enter');
  await panel().getByText('Phần đầu').waitFor();
  await panel().getByRole('button', { name: 'Dừng trả lời' }).click();
  await idle();
  fake.hang = false;
  await panel().getByText('Phần đầu').waitFor();
  await panel().getByRole('button', { name: 'Cuộc trò chuyện mới' }).click();
  await until('đã xóa', async () => (await panel().getByText('Phần đầu').count()) === 0);
});
await test('hết lượt miễn phí: nói rõ lý do', async () => {
  fake.fail = 429;
  await say('a');
  fake.fail = 0;
  await panel().getByText(/Đã hết lượt miễn phí/).waitFor();
});
await test('Claude và AI trên máy: đổi dịch vụ trong Cài đặt rồi hỏi được', async () => {
  await ui.evaluate(() => window.webcrm.ai.setProvider('claude'));
  await ui.evaluate((k) => window.webcrm.ai.saveKey(k), GOOD_KEY);
  fake.answer = ['Trả lời từ Claude'];
  await say('b');
  await panel().getByText('Trả lời từ Claude').waitFor();
  assert.equal(asked().at(-1)!.path, '/claude/v1/messages');
  await ui.evaluate(() => window.webcrm.ai.setProvider('local'));
  fake.answer = ['Trả lời từ máy này'];
  await say('c');
  await panel().getByText('Trả lời từ máy này').waitFor();
  assert.equal(asked().at(-1)!.body.model, 'qwen3:8b');
  assert.equal(asked().at(-1)!.headers['authorization'], undefined);
  await ui.evaluate(() => window.webcrm.ai.setProvider('gemini'));
});
await test('website không gọi được trợ lý; cửa sổ riêng tư hỏi được nhưng không đổi được khóa', async () => {
  const page = await go(`${SITE}/`);
  assert.equal(await page.evaluate(() => typeof (window as { webcrm?: unknown }).webcrm), 'undefined');
  await ui.evaluate(() => window.webcrm.command('new-private-window'));
  const secret = await until('cửa sổ riêng tư', async () => app.windows().find((w) => w.url().endsWith('?private')));
  await until('sẵn sàng', async () => (await secret.evaluate(() => window.webcrm.getState())).tabs.length > 0);
  assert.equal((await secret.evaluate(() => window.webcrm.ai.settings())).ready, true);
  assert.equal(await secret.evaluate(() => window.webcrm.ai.removeKey().then(() => 'được', () => 'không')), 'không');
  assert.equal((await secret.evaluate(() => window.webcrm.ai.chat())).messages.length, 0);
  // Chọn AI ở cửa sổ riêng tư không đổi lựa chọn của hồ sơ.
  await secret.evaluate(() => window.webcrm.aiSite.choose('copilot'));
  assert.equal((await ui.evaluate(() => window.webcrm.aiSite.state())).choice, 'key');
  await secret.evaluate(() => void window.webcrm.command('close-window')).catch(() => undefined);
});
await test('mở lại ứng dụng: còn khóa, hết cuộc trò chuyện, khóa không nằm trên đĩa ở dạng chữ thường', async () => {
  await app.close();
  for (const file of files(folder)) {
    const data = readFileSync(file);
    assert.ok(!data.includes(GOOD_KEY), file);
    assert.ok(!data.includes('Là ngày nào?'), file);
  }
  await start();
  assert.equal((await ui.evaluate(() => window.webcrm.ai.settings())).ready, true);
  assert.equal((await ui.evaluate(() => window.webcrm.ai.chat())).messages.length, 0);
  await ui.evaluate(() => window.webcrm.ai.removeKey());
  assert.equal((await ui.evaluate(() => window.webcrm.ai.settings())).ready, false);
});

await app.close();
fake.close();
site.closeAllConnections();
site.close();
console.log(`${passed} đạt, ${failed} hỏng`);
process.exit(failed ? 1 : 0);
