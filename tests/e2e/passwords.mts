/** Lưu mật khẩu và tự điền trên ứng dụng thật, với website chạy trên máy cục bộ. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-mk-'));
const userData = join(work, 'du-lieu');
/** Thư mục ứng dụng khác, khi cần bật lại chuỗi khóa của Linux mà Playwright tắt đi. */
const ROOT = process.env['WEBCRM_APP_ROOT'] ?? '.';
const RIGHT = 'Bi-Mat-Rat-Dai-77';

const PAGES: Record<string, string> = {
  '/vao': `<form method="post" action="/gui"><input name="q" placeholder="Tìm"><br><br><label>Email <input name="email" type="email" autocomplete="username"></label><label>Mật khẩu <input name="pass" type="password"></label><button>Vào</button></form>`,
  '/khong-form': `<div id="khung"><input id="user" placeholder="Tên"><input id="pass" type="password"><div role="button" id="nut">Vào</div></div>
    <script>nut.onclick = () => { if (pass.value.length > 12) setTimeout(() => khung.remove(), 300); else khung.dataset.sai = 1; }</script>`,
  '/buoc-1': `<form action="/buoc-2"><input name="identifier" id="identifierId" type="email"><button>Tiếp</button></form>`,
  '/buoc-2': `<form method="post" action="/gui"><input name="pass" type="password"><button>Vào</button></form>`,
  '/dang-ky': `<form method="post" action="/gui"><input name="email" type="email"><input name="pass" type="password" autocomplete="new-password"><input name="lai" type="password" autocomplete="new-password"><button>Tạo</button></form>`,
  '/the': `<form method="post" action="/gui"><input name="name"><input name="cvv" type="password" maxlength="3"><button>Trả</button></form>`,
  '/trong': '<h1>Đã vào</h1>'
};
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  const title = pathname.slice(1);
  if (pathname === '/gui') {
    let body = '';
    req.on('data', (c: Buffer) => (body += c));
    req.on('end', () => {
      const pass = new URLSearchParams(body).get('pass') ?? '';
      const from = new URL(req.headers.referer ?? '/vao', 'http://x').pathname;
      res.writeHead(303, { location: pass.length >= 12 || from !== '/vao' ? '/trong' : '/vao' }).end();
    });
    return;
  }
  const html = pathname === '/khung' ? `<iframe width="700" height="200" src="http://localhost:${port()}/vao"></iframe>` : PAGES[pathname] ?? '';
  res.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><title>${title}</title>${html}`);
});
const port = (): number => (server.address() as AddressInfo).port;
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${port()}`;
const plain = `http://khong-ma-hoa.test:${port()}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;

/** Câu trả lời giả của hệ điều hành: mã trả về như của native/mo-khoa. `blank`: máy không có mật khẩu đăng nhập. */
interface Gate { gate: { answer: number; asked: string[]; blank: boolean } }
const gate = (change: Partial<Gate['gate']> = {}): Promise<Gate['gate']> => app.evaluate((_electron, c) => Object.assign((globalThis as unknown as Gate).gate, c), change);
let app!: ElectronApplication;
let ui!: Page;
const problems: string[] = [];
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 9000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(probe).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const state = (w = ui) => w.evaluate(() => window.webcrm.getState());
async function start(): Promise<boolean> {
  app = await _electron.launch({ args: [ROOT, `--user-data-dir=${userData}`, '--no-proxy-server', '--host-resolver-rules=MAP khong-ma-hoa.test 127.0.0.1'], env, colorScheme: null });
  ui = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
  ui.setDefaultTimeout(20_000);
  ui.on('pageerror', (e) => problems.push(e.message));
  ui.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await until('sẵn sàng', async () => (await state()).tabs.length > 0);
  await app.evaluate(() => {
    // Thay hộp thoại hỏi mật khẩu của hệ điều hành. Bản cài khóa cổng gỡ lỗi này (electron-builder.cjs) nên không ai làm vậy được.
    const g = globalThis as unknown as Gate;
    g.gate = { answer: 0, asked: [], blank: false };
    const childProcess = process.getBuiltinModule('node:child_process');
    const real = childProcess.execFile;
    childProcess.execFile = ((command: string, args: string[], options: object, done: (e: Error | null, out: string, err: string) => void) => {
      if (command === 'passwd') return void done(null, g.gate.blank ? 'an NP 2027-01-01' : 'an P 2027-01-01', '');
      if (!/mo-khoa|pkcheck|out-native/.test(command)) return (real as Function)(command, args, options, done);
      g.gate.asked.push(args.join(' '));
      const code = g.gate.blank ? 2 : g.gate.answer;
      setTimeout(() => done(code === 0 ? null : Object.assign(new Error('giả'), { code }), '', ''), 100);
    }) as never;
  });
  return app.evaluate(({ safeStorage, dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as never;
    if (safeStorage.isEncryptionAvailable()) return true;
    // Môi trường thử không có chuỗi khóa: giữ nguyên đường đi, chỉ thay phần mã hóa.
    safeStorage.isEncryptionAvailable = () => true;
    safeStorage.encryptString = (text) => Buffer.from(Buffer.from(text).map((b) => b ^ 90));
    safeStorage.decryptString = (sealed) => Buffer.from(sealed.map((b) => b ^ 90)).toString();
    return false;
  });
}
const activeUrl = async (w = ui) => { const s = await state(w); return s.tabs.find((t) => t.id === s.activeTabId)!; };
let visits = 0;
/** Mỗi lần mở một địa chỉ riêng, để không nhầm với tab khác đang mở cùng trang. */
async function visit(path: string, host = base, w = ui): Promise<Page> {
  const url = `${host}${path}?n=${++visits}`;
  await w.evaluate((u) => window.webcrm.navigate(u), url);
  await until(path, async () => { const t = await activeUrl(w); return t.url === url && !t.loading; });
  const page = await until('trang', () => app.windows().find((p) => p.url() === url));
  page.setDefaultTimeout(20_000);
  await pause(700);
  return page;
}
const shot = async (name: string): Promise<void> => {
  await pause(400);
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
const bar = (w = ui) => w.getByRole('alertdialog', { name: 'Lưu mật khẩu' });
const saved = async () => (await ui.evaluate(() => window.webcrm.passwords.list())).items;
const names = async () => (await saved()).map((i) => `${i.host.split(':')[0]} ${i.username}`).sort();
const gone = (what: string, probe: () => Promise<number>) => until(what, async () => (await probe()) === 0);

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
    await shot(`loi-mk-${failed}`).catch(() => undefined);
  }
}

const realKeys = await start();
console.log(realKeys ? 'Dùng chuỗi khóa thật của máy.' : 'Dùng mã hóa giả.');

await test('đăng nhập sai thì không hỏi; đăng nhập đúng thì hỏi lưu', async () => {
  let page = await visit('/vao');
  await page.getByLabel('Email').fill('yen@example.com');
  await page.getByLabel('Mật khẩu').fill('sai');
  await page.getByRole('button').click();
  await pause(3500);
  assert.equal(await bar().count(), 0, 'đăng nhập sai');
  page = await visit('/vao');
  await page.getByLabel('Email').fill('yen@example.com');
  await page.getByLabel('Mật khẩu').fill(RIGHT);
  await page.getByLabel('Mật khẩu').press('Enter');
  await bar().waitFor();
  assert.equal(await bar().getByLabel('Tên đăng nhập').inputValue(), 'yen@example.com');
  assert.ok(!JSON.stringify(await state()).includes(RIGHT), 'giao diện không nhận mật khẩu');
  await shot('70-hoi-luu-mat-khau');
  await bar().getByRole('button', { name: 'Lưu', exact: true }).click();
  await until('đã lưu', async () => (await names()).join() === '127.0.0.1 yen@example.com');
  assert.equal(await bar().count(), 0);
});
await test('mở lại trang thì tự điền; đăng nhập lại không hỏi nữa', async () => {
  const page = await visit('/vao');
  await until('tự điền', async () => (await page.getByLabel('Mật khẩu').inputValue()) === RIGHT);
  assert.equal(await page.getByLabel('Email').inputValue(), 'yen@example.com');
  await page.getByRole('button').click();
  await until('đã vào', async () => (await activeUrl()).url.endsWith('/trong'));
  await pause(2500);
  assert.equal(await bar().count(), 0);
});
await test('mật khẩu mới của tài khoản cũ: hỏi cập nhật', async () => {
  const page = await visit('/vao');
  await until('tự điền', async () => (await page.getByLabel('Mật khẩu').inputValue()) === RIGHT);
  await page.getByLabel('Mật khẩu').fill(`${RIGHT}-moi`);
  await page.getByRole('button').click();
  await bar().getByRole('button', { name: 'Cập nhật' }).click();
  const [item] = await until('một mục', async () => { const s = await saved(); return s.length === 1 && s; });
  await until('mật khẩu mới', async () => (await ui.evaluate((id) => window.webcrm.passwords.reveal(id), item!.id)) === `${RIGHT}-moi`);
});
await test('hai tài khoản: bấm vào ô thì chọn được, bấm trên danh sách thì điền', async () => {
  await ui.evaluate((u) => window.webcrm.passwords.save({ address: u, username: 'hai@example.com', password: 'Mat-Khau-Thu-Hai-9' }), base);
  const page = await visit('/vao');
  await page.getByLabel('Email').click();
  const picker = ui.getByRole('dialog', { name: 'Chọn tài khoản để điền' });
  await picker.waitFor();
  await shot('71-chon-tai-khoan');
  const box = (await picker.boundingBox())!;
  const field = await page.getByLabel('Email').evaluate((e) => e.getBoundingClientRect().toJSON() as { left: number; bottom: number });
  const top = await ui.evaluate(() => document.querySelector('header')!.getBoundingClientRect().height);
  assert.ok(Math.abs(box.y - top - field.bottom) < 8 && Math.abs(box.x - Math.max(8, field.left)) < 8, 'nằm ngay dưới ô');
  await picker.getByRole('button', { name: /hai@example.com/ }).click();
  await until('đã điền', async () => (await page.getByLabel('Mật khẩu').inputValue()) === 'Mat-Khau-Thu-Hai-9');
  assert.equal(await page.getByLabel('Email').inputValue(), 'hai@example.com');
  await gone('đóng danh sách', () => picker.count());
  await page.getByLabel('Email').click();
  await picker.waitFor();
  await page.keyboard.type('a');
  await gone('gõ thì danh sách đóng', () => picker.count());
});
await test('nút chìa khóa trên thanh công cụ cũng điền được', async () => {
  const page = await visit('/vao');
  await ui.getByRole('button', { name: 'Điền mật khẩu đã lưu' }).click();
  await ui.getByRole('dialog', { name: 'Mật khẩu đã lưu cho trang này' }).getByRole('button', { name: /yen@example.com/ }).click();
  await until('đã điền', async () => (await page.getByLabel('Email').inputValue()) === 'yen@example.com');
  await visit('/trong');
  assert.equal(await ui.getByRole('button', { name: 'Điền mật khẩu đã lưu' }).count(), 0);
});
await test('trang không dùng form: hỏi khi ô mật khẩu biến mất', async () => {
  const page = await visit('/khong-form', `http://localhost:${port()}`);
  await page.locator('#user').fill('spa');
  await page.locator('#pass').fill('chua-dung');
  await page.locator('#nut').click();
  await pause(2200);
  assert.equal(await bar().count(), 0);
  await page.locator('#pass').fill(RIGHT);
  await page.locator('#nut').click();
  await bar().waitFor();
  assert.equal(await bar().getByLabel('Tên đăng nhập').inputValue(), 'spa');
  await bar().getByRole('button', { name: 'Để sau, lần tới hỏi lại' }).click();
  await gone('đóng', () => bar().count());
});
await test('đăng nhập hai bước: nhớ tên từ bước trước; "Không bao giờ" thì thôi hỏi', async () => {
  const host = `http://localhost:${port()}`;
  const twoSteps = async (): Promise<void> => {
    let page = await visit('/buoc-1', host);
    await page.locator('#identifierId').fill('google@example.com');
    await page.getByRole('button').click();
    page = await until('bước 2', () => app.windows().find((p) => p.url().includes('/buoc-2')));
    await page.locator('input').fill(RIGHT);
    await page.getByRole('button').click();
  };
  await twoSteps();
  await bar().waitFor();
  assert.equal(await bar().getByLabel('Tên đăng nhập').inputValue(), 'google@example.com');
  await bar().getByRole('button', { name: 'Không bao giờ' }).click();
  await until('đã nhớ', async () => (await ui.evaluate(() => window.webcrm.passwords.list())).never.length === 1);
  await twoSteps();
  await pause(2800);
  assert.equal(await bar().count(), 0);
  await ui.evaluate((o) => window.webcrm.passwords.allowSite(o), host);
});
await test('đăng ký: gợi ý mật khẩu mạnh cho cả hai ô, không điền mật khẩu cũ, rồi hỏi lưu', async () => {
  const page = await visit('/dang-ky');
  const [one, two] = [page.locator('[name=pass]'), page.locator('[name=lai]')];
  assert.equal(await one.inputValue(), '', 'không tự điền vào ô đăng ký');
  await page.locator('[name=email]').fill('moi@example.com');
  await one.click();
  await ui.getByRole('button', { name: /Dùng mật khẩu mạnh/ }).click();
  const made = await until('đã tạo', () => one.inputValue());
  assert.equal(made.length, 16);
  assert.equal(await two.inputValue(), made);
  await page.getByRole('button').click();
  await bar().getByRole('button', { name: 'Lưu', exact: true }).click();
  const item = await until('đã lưu', async () => (await saved()).find((i) => i.username === 'moi@example.com'));
  assert.equal(await ui.evaluate((id) => window.webcrm.passwords.reveal(id), item.id), made);
});
await test('mã bảo mật của thẻ không bị coi là mật khẩu', async () => {
  const page = await visit('/the');
  await page.locator('[name=name]').fill('NGUYEN YEN');
  await page.locator('[name=cvv]').fill('123');
  await page.getByRole('button').click();
  await pause(3000);
  assert.equal(await bar().count(), 0);
});
await test('trang http thường: không tự điền, chỉ điền khi được chọn', async () => {
  await ui.evaluate((u) => window.webcrm.passwords.save({ address: u, username: 'http', password: 'Khong-Ma-Hoa-55' }), plain);
  const page = await visit('/vao', plain);
  await pause(800);
  assert.equal(await page.getByLabel('Mật khẩu').inputValue(), '');
  await page.getByLabel('Mật khẩu').click();
  await ui.getByRole('dialog', { name: 'Chọn tài khoản để điền' }).getByRole('button', { name: /^http/ }).click();
  await until('đã điền', async () => (await page.getByLabel('Mật khẩu').inputValue()) === 'Khong-Ma-Hoa-55');
});
await test('khung nhúng của trang khác: không tự điền, bấm chọn thì điền đúng tài khoản của khung', async () => {
  await ui.evaluate((u) => window.webcrm.passwords.save({ address: u, username: 'trong-khung', password: 'Trong-Khung-4321' }), `http://localhost:${port()}`);
  const page = await visit('/khung');
  const frame = await until('khung', () => page.frames().find((f) => f.url().endsWith('/vao')));
  await pause(800);
  assert.equal(await frame.getByLabel('Mật khẩu').inputValue(), '');
  await frame.getByLabel('Mật khẩu').click();
  const picker = ui.getByRole('dialog', { name: 'Chọn tài khoản để điền' });
  await picker.waitFor();
  assert.equal(await picker.getByText('yen@example.com').count(), 0, 'không lộ tài khoản của trang ngoài');
  await picker.getByRole('button', { name: /trong-khung/ }).click();
  await until('đã điền', async () => (await frame.getByLabel('Mật khẩu').inputValue()) === 'Trong-Khung-4321');
});
await test('website không thấy API mật khẩu và không giả được IPC', async () => {
  const page = await visit('/vao');
  assert.equal(await page.evaluate(`typeof window.webcrm + typeof window.require + typeof window.ipcRenderer + typeof window.process`), 'undefined'.repeat(4));
  const id = (await saved()).find((i) => i.username === 'trong-khung')!.id;
  await ui.evaluate((n) => window.webcrm.passwords.fill(n), id);
  await pause(300);
  assert.notEqual(await page.getByLabel('Mật khẩu').inputValue(), 'Trong-Khung-4321', 'tài khoản của trang khác không điền được');
  for (const call of ['reveal(0)', `reveal('1')`, 'remove(99999)', `save({ address: 'file:///etc', username: '', password: 'x' })`, `save({ address: 'a.vn', username: 'x', password: '' })`]) {
    assert.equal(await ui.evaluate(`window.webcrm.passwords.${call}.then(() => 'nhận', () => 'từ chối')`), 'từ chối', call);
  }
});
await test('cửa sổ riêng tư: không hỏi lưu, không tự điền, vẫn chọn được tài khoản', async () => {
  await ui.evaluate(() => window.webcrm.command('new-private-window'));
  const hidden = await until('cửa sổ riêng tư', async () => {
    for (const w of app.windows()) if (w.url().startsWith('webcrm://ui') && (await state(w)).isPrivate && (await state(w)).tabs.length) return w;
    return null;
  });
  const before = await names();
  const page = await visit('/dang-ky', base, hidden);
  await page.locator('[name=email]').fill('an@example.com');
  await page.locator('[name=pass]').fill(RIGHT);
  await page.getByRole('button').click();
  await pause(4500);
  assert.equal(await bar(hidden).count(), 0);
  const login = await visit('/vao', base, hidden);
  await pause(500);
  assert.equal(await login.getByLabel('Mật khẩu').inputValue(), '');
  await login.getByLabel('Mật khẩu').click();
  await hidden.getByRole('dialog', { name: 'Chọn tài khoản để điền' }).getByRole('button', { name: /yen@example.com/ }).click();
  await until('đã điền', async () => (await login.getByLabel('Mật khẩu').inputValue()) === `${RIGHT}-moi`);
  assert.deepEqual(await names(), before);
  await hidden.evaluate(() => window.webcrm.command('close-window')).catch(() => undefined);
});

const main = () => ui.getByRole('main');
await test('trang Mật khẩu trong Cài đặt: nhập file, tìm, xem, chép, sửa, xóa', async () => {
  const csv = join(work, 'edge.csv');
  writeFileSync(csv, `name,url,username,password,note\napple,https://www.apple.com/vn,tao@example.com,abc123,\napple,https://account.apple.com/,tao2@example.com,Dung-Chung-2468,\ncanva,https://www.canva.com/login,canva@example.com,Dung-Chung-2468,\nung dung,android://x@com.app/,a,b,\nlocal,${base}/vao,yen@example.com,khac,\n`);
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never; }, csv);
  await ui.evaluate(() => window.webcrm.command('open-settings'));
  await ui.getByRole('button', { name: 'Mật khẩu', exact: true }).click();
  await main().getByRole('button', { name: 'Chọn file…' }).click();
  await main().getByText('Đã nhập 3 mật khẩu. 1 tài khoản có mật khẩu khác trong file').waitFor();
  await main().getByText('apple.com', { exact: true }).waitFor();
  await main().getByRole('button', { name: 'Kiểm tra', exact: true }).click();
  await main().getByText('2 mật khẩu dùng chung ở nhiều trang').waitFor();
  await main().getByRole('button', { name: /apple\.com/ }).click();
  await shot('72-quan-ly-mat-khau');
  await main().getByLabel('Tìm trang hoặc tài khoản').fill('CANVA');
  await gone('đã lọc', () => main().getByText('apple.com', { exact: true }).count());
  const eye = main().getByRole('button', { name: 'Hiện mật khẩu của canva@example.com' });
  const fresh = async (): Promise<number> => (await gate()).asked.length;
  let asked = await fresh();
  await gate({ answer: 1 });
  await eye.click();
  await until('đã hỏi', async () => (await fresh()) === asked + 1);
  await pause(300);
  assert.equal(await main().getByText('Dung-Chung-2468').count(), 0, 'bấm Hủy thì không hiện');
  await gate({ answer: 0 });
  await eye.click();
  await main().getByText('Dung-Chung-2468').waitFor();
  await main().getByRole('button', { name: 'Ẩn mật khẩu của canva@example.com' }).click();
  await eye.click();
  await main().getByText('Dung-Chung-2468').waitFor();
  assert.equal(await fresh(), asked + 3, 'lần nào xem cũng hỏi');
  asked = await fresh();
  await main().getByRole('button', { name: 'Chép mật khẩu của canva@example.com' }).click();
  await main().getByText('Đã chép').waitFor();
  assert.equal(await app.evaluate(async ({ clipboard }) => clipboard.readText()), 'Dung-Chung-2468');
  await main().getByRole('button', { name: 'Sửa canva@example.com' }).click();
  const dialog = ui.getByRole('dialog', { name: 'Sửa mật khẩu' });
  await dialog.waitFor();
  assert.equal(await fresh(), asked + 2, 'chép và sửa đều hỏi');
  await dialog.getByLabel('Tên đăng nhập hoặc email').fill('doi@example.com');
  await dialog.getByRole('button', { name: 'Tạo mật khẩu mạnh' }).click();
  await shot('73-sua-mat-khau');
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await main().getByText('doi@example.com').waitFor();
  assert.equal(await fresh(), asked + 2, 'lưu ngay sau khi sửa thì không hỏi lại');
  await main().getByRole('button', { name: 'Xóa doi@example.com' }).click();
  await main().getByText('Không tìm thấy tài khoản nào.').waitFor();
  await main().getByLabel('Tìm trang hoặc tài khoản').fill('');
});
await test('xuất file: đủ tài khoản, chỉ chủ máy đọc được', async () => {
  const out = join(work, 'xuat.csv');
  await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never; }, out);
  await main().getByRole('button', { name: 'Xuất file…' }).click();
  await main().getByText(/Đã xuất \d+ mật khẩu/).waitFor();
  const rows = readFileSync(out, 'utf8').trim().split('\r\n');
  assert.equal(rows.length, (await saved()).length + 1);
  assert.ok(rows.some((r) => r.includes(`${RIGHT}-moi`)));
  if (process.platform !== 'win32') assert.equal(statSync(out).mode & 0o777, 0o600);
});
await test('chưa qua bước hỏi mật khẩu máy thì không lấy được mật khẩu bằng cách nào', async () => {
  const item = (await saved()).find((i) => i.username === 'yen@example.com')!;
  const out = join(work, 'khong-duoc-co.csv');
  await app.evaluate(({ dialog, clipboard }, path) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never;
    return void clipboard.writeText('trống');
  }, out);
  const attempt = (call: string): Promise<string> => ui.evaluate(`window.webcrm.passwords.${call}.then((v) => String(v), (e) => 'lỗi: ' + e.message)`);
  const everything = async (): Promise<string[]> => {
    const answers = [];
    for (const call of [`reveal(${item.id})`, `copy(${item.id})`, `edit(${item.id})`, `save({ id: ${item.id}, address: 'https://ke-trom.vn', username: 'x' })`, 'exportCsv()']) answers.push(await attempt(call));
    assert.ok(!JSON.stringify(answers).includes(RIGHT));
    assert.equal(await app.evaluate(async ({ clipboard }) => clipboard.readText()), 'trống');
    assert.equal(existsSync(out), false);
    assert.equal((await saved()).find((i) => i.id === item.id)!.host, item.host, 'địa chỉ không đổi');
    return answers;
  };
  await gate({ answer: 1 });
  const [view, copy, edit, save, all] = await everything();
  assert.deepEqual([view, copy, edit, all], ['null', 'false', 'false', 'null']);
  assert.match(save!, /Chưa lưu/);
  await gate({ blank: true });
  for (const answer of await everything()) assert.match(answer, /chưa có mật khẩu đăng nhập/);
  await main().getByRole('button', { name: 'Xuất file…' }).click();
  await main().getByText(/Máy này chưa có mật khẩu đăng nhập/).waitFor();
  await shot('74-may-khong-co-mat-khau');
  await gate({ blank: false, answer: 127 });
  for (const answer of await everything()) assert.match(answer, /Không mở được cửa sổ/);
  // Xác nhận một lần chỉ dùng cho một lần lưu của đúng tài khoản đó.
  await gate({ answer: 0 });
  assert.equal(await attempt(`edit(${item.id})`), 'true');
  await gate({ answer: 1 });
  const other = (await saved()).find((i) => i.id !== item.id)!;
  assert.match(await attempt(`save({ id: ${other.id}, address: '${other.origin}', username: 'x' })`), /Chưa lưu/);
  const same = `save({ id: ${item.id}, address: '${item.origin}', username: '${item.username}' })`;
  assert.equal(await attempt(same), 'undefined');
  assert.match(await attempt(same), /Chưa lưu/);
  await gate({ answer: 0 });
});
await test('tắt "Hỏi lưu" và "Tự điền" thì thôi', async () => {
  for (const key of ['passwords.save', 'passwords.autofill'] as const) await ui.evaluate((k) => window.webcrm.settings.set(k, false), key);
  let page = await visit('/vao');
  await pause(500);
  assert.equal(await page.getByLabel('Mật khẩu').inputValue(), '');
  await page.getByLabel('Email').fill('ba@example.com');
  await page.getByLabel('Mật khẩu').fill(RIGHT);
  await page.getByRole('button').click();
  await pause(3000);
  assert.equal(await bar().count(), 0);
  for (const key of ['passwords.save', 'passwords.autofill'] as const) await ui.evaluate((k) => window.webcrm.settings.set(k, true), key);
});
await test('mở lại ứng dụng: mật khẩu còn nguyên, file trên đĩa không chứa mật khẩu đọc được', async () => {
  const before = await names();
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
  await pause(1500);
  // Windows khóa file cho tới khi các tiến trình con của Chromium đóng hẳn, máy chậm thì lâu hơn.
  let leaks: string[] | null = null;
  await until('ứng dụng nhả hết file', () => {
    try {
      leaks = readdirSync(userData, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
        .map((f) => join(f.parentPath, f.name)).filter((f) => readFileSync(f).includes(RIGHT));
    } catch (error) {
      if (!['EBUSY', 'ENOENT'].includes((error as NodeJS.ErrnoException).code!)) throw error;
    }
    return Promise.resolve(leaks !== null);
  });
  assert.deepEqual(leaks, []);
  await start();
  assert.deepEqual(await names(), before);
  const page = await visit('/vao');
  await until('tự điền', async () => (await page.getByLabel('Mật khẩu').inputValue()) !== '');
});
await test('xóa dữ liệu duyệt web: mật khẩu chỉ bị xóa khi được chọn', async () => {
  await ui.evaluate(() => window.webcrm.privacy.clear(['history'], 'all'));
  assert.ok((await saved()).length > 0);
  await ui.evaluate(() => window.webcrm.privacy.clear(['passwords'], 'all'));
  assert.equal((await saved()).length, 0);
});
await test('giao diện không báo lỗi', async () => assert.deepEqual(problems, []));

await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
await pause(800);
server.close();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${failed} lỗi. Ảnh chụp: ${SHOTS}`);
process.exit(failed ? 1 : 0);
