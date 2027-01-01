/**
 * Đăng nhập email và đồng bộ dấu trang giữa hai máy (hai thư mục dữ liệu). Chạy cùng cách với run.mts.
 * Mặc định dùng máy chủ giả. Đặt WEBCRM_SYNC_URL và WEBCRM_SYNC_KEY để chạy với một Supabase thật dùng riêng cho việc thử;
 * thêm WEBCRM_SYNC_MAILBOX (địa chỉ trả về mã mới nhất của ?to=) thì thử cả phần gửi mã.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { FAKE_KEY, startFakeSupabase } from '../support/fake-supabase.mts';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
/** Ảnh chỉ để người xem lại, không phải một bước kiểm tra: máy Mac ảo chip Intel của GitHub có lúc không chụp được. */
const picture = async (page: Page, name: string): Promise<void> => {
  await page.screenshot({ path: join(SHOTS, `${name}.png`) }).catch((error: Error) => console.log(`  (không chụp được ảnh ${name}: ${error.message.split('\n')[0]})`));
};
const work = mkdtempSync(join(tmpdir(), 'webcrm-dong-bo-'));
const fake = process.env['WEBCRM_SYNC_URL'] ? null : await startFakeSupabase();
const URL_ = fake?.url ?? process.env['WEBCRM_SYNC_URL']!;
const KEY = fake ? FAKE_KEY : process.env['WEBCRM_SYNC_KEY']!;
/** Thư mục ứng dụng khác, khi cần bật lại chuỗi khóa của Linux mà Playwright tắt đi. */
const ROOT = process.env['WEBCRM_APP_ROOT'] ?? makeApp({ url: '', key: '' });

/** Thư mục ứng dụng chỉ khác bản thật ở máy chủ đồng bộ, để bài thử không bao giờ chạm tới máy chủ của người dùng. */
function makeApp(syncServer: { url: string; key: string }): string {
  const root = mkdtempSync(join(work, 'app-'));
  const out = process.env['WEBCRM_LEGACY'] === '1' ? 'out-legacy' : 'out';
  for (const name of [out, 'build', 'vendor']) if (existsSync(name)) symlinkSync(resolve(name), join(root, name));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ ...JSON.parse(readFileSync('package.json', 'utf8')), main: `${out}/main/main.js`, syncServer }));
  return root;
}
const EMAIL = `thu-${Date.now()}@example.com`;
const SECRET = 'Mật khẩu WebCRM';
const PASSWORD = 'mat-khau-de-thu-123';
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;

async function until<T>(what: string, probe: () => Promise<T | false | undefined | null>, ms = 12_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe().catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}

class Machine {
  app!: ElectronApplication;
  ui!: Page;
  /** Máy có chuỗi khóa thật, nên lần mở sau vẫn đăng nhập. */
  keepsLogin = false;
  readonly name: string;
  private readonly root: string;
  constructor(name: string, root = ROOT) {
    this.name = name;
    this.root = root;
  }
  get folder() { return join(work, this.name); }
  async start(): Promise<this> {
    this.app = await _electron.launch({ args: [this.root, `--user-data-dir=${this.folder}`, '--no-proxy-server'], env: { ...env, WEBCRM_BROWSER_DATA: this.home }, colorScheme: null });
    this.ui = await until('giao diện', async () => this.app.windows().find((w) => w.url().startsWith('webcrm://ui')));
    this.ui.setDefaultTimeout(20_000);
    await until('sẵn sàng', async () => (await this.ui.evaluate(() => window.webcrm.getState())).tabs.length > 0);
    // Môi trường thử không có chuỗi khóa của hệ điều hành: giữ nguyên đường đi, chỉ thay phần mã hóa.
    this.keepsLogin = await this.app.evaluate(({ safeStorage }) => {
      if (safeStorage.isEncryptionAvailable()) return true;
      safeStorage.isEncryptionAvailable = () => true;
      safeStorage.encryptString = (text) => Buffer.from(Buffer.from(text).map((b) => b ^ 90));
      safeStorage.decryptString = (sealed) => Buffer.from(sealed.map((b) => b ^ 90)).toString();
      return false;
    });
    await this.answer(0);
    return this;
  }
  get home() { return join(work, `nha-${this.name}`); }
  /** Đặt dấu trang giả của Edge vào máy này. Không bài nào đọc dấu trang thật của người chạy thử. */
  edge(email: string, titles: string[], folder = 'Default'): void {
    const base = process.platform === 'win32' ? 'Microsoft/Edge/User Data' : process.platform === 'darwin' ? 'Microsoft Edge' : 'microsoft-edge';
    const dir = join(this.home, base, folder);
    mkdirSync(dir, { recursive: true });
    const children = titles.map((t) => ({ type: 'url', name: t, url: `https://${t}.example/`, date_added: '13350000000000000' }));
    writeFileSync(join(dir, 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: { type: 'folder', name: 'Favorites bar', children } } }));
    writeFileSync(join(dir, 'Preferences'), JSON.stringify({ account_info: [{ email }] }));
  }
  /** Ảnh tài khoản mà Edge giữ trong hồ sơ của nó. */
  edgePhoto(png: Buffer): void {
    const base = process.platform === 'win32' ? 'Microsoft/Edge/User Data' : process.platform === 'darwin' ? 'Microsoft Edge' : 'microsoft-edge';
    writeFileSync(join(this.home, base, 'Default', 'Edge Profile Picture.png'), png);
  }
  /** Câu trả lời có sẵn cho hộp thoại; `asked` là những câu đã được hỏi. */
  answer = (response: number) => this.app.evaluate(({ dialog }, r) => {
    const box = globalThis as never as { asked: string[] };
    box.asked = [];
    dialog.showMessageBox = (async (_w: unknown, options: { message: string }) => { box.asked.push(options.message); return { response: r, checkboxChecked: false }; }) as never;
  }, response);
  asked = () => this.app.evaluate(() => (globalThis as never as { asked: string[] }).asked);
  /** Giao diện của cửa sổ thuộc hồ sơ khác hồ sơ đầu tiên. */
  other = () => until('cửa sổ của hồ sơ riêng', async () => {
    for (const w of this.app.windows()) if (w !== this.ui && w.url().startsWith('webcrm://ui') && (await w.evaluate(() => window.webcrm.sync.state())).status === 'synced') return w;
    return null;
  });
  async open(): Promise<void> {
    await this.ui.evaluate(() => window.webcrm.command('open-settings'));
    await this.ui.getByRole('button', { name: 'Đăng nhập, đồng bộ' }).click();
  }
  async setServer(url = URL_, key = KEY): Promise<void> {
    await this.ui.getByLabel('Địa chỉ dự án').fill(url);
    await this.ui.getByLabel('Khóa công khai').fill(key);
    await this.ui.getByRole('button', { name: 'Lưu máy chủ' }).click();
  }
  async signIn(email = EMAIL, password = PASSWORD): Promise<void> {
    await this.ui.getByLabel('Email').fill(email);
    await this.ui.getByLabel(SECRET, { exact: true }).fill(password);
    await this.ui.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  }
  add = (title: string) => this.ui.evaluate(async (t) => {
    const [bar] = await window.webcrm.bookmarks.tree();
    await window.webcrm.bookmarks.addPage({ url: `https://${t}.example/`, title: t }, bar!.id);
  }, title);
  titles = () => this.ui.evaluate(async () => (await window.webcrm.bookmarks.tree())[0]!.children.map((c) => c.title));
  state = () => this.ui.evaluate(() => window.webcrm.sync.state());
  now = () => this.ui.evaluate(() => window.webcrm.sync.now());
  says = (text: string | RegExp) => this.ui.getByText(text).first().waitFor();
  onBar = (title: string) => this.ui.getByRole('toolbar', { name: 'Thanh dấu trang' }).getByRole('button', { name: title }).waitFor();
}

let failed = 0;
let passed = 0;
async function test(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    passed += 1;
    console.log(`✓ ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`✗ ${name}\n  ${(error as Error).message}`);
  }
}

/** Mã trong thư: của máy chủ giả, hoặc do hộp thư thử ở WEBCRM_SYNC_MAILBOX trả về. */
const codeFor = (email: string): Promise<string> => until('thư có mã', async () =>
  fake ? fake.codes.get(email) : (await fetch(`${process.env['WEBCRM_SYNC_MAILBOX']}/?to=${email}`)).text());
/** Máy chủ thật có hộp thư thử thì bật "Confirm email", nên tạo tài khoản xong phải nhập mã. */
async function enterCode(ui: Page, email: string): Promise<void> {
  if (fake || !process.env['WEBCRM_SYNC_MAILBOX']) return;
  await ui.getByLabel('Mã trong email').fill(await codeFor(email));
  await ui.getByRole('button', { name: 'Xác nhận' }).click();
}

const [a, b] = await Promise.all([new Machine('may-a').start(), new Machine('may-b').start()]);

await test('chưa có máy chủ: chỉ hỏi máy chủ, từ chối khóa bí mật', async () => {
  await a.open();
  await a.ui.getByLabel('Địa chỉ dự án').waitFor();
  assert.equal(await a.ui.getByLabel(SECRET, { exact: true }).count(), 0);
  await a.setServer(URL_, 'sb_secret_abcdefghijklmnop');
  await a.says(/Đây là khóa bí mật/);
  await a.setServer();
  await a.ui.getByLabel(SECRET, { exact: true }).waitFor();
});
await test('bấm con mắt thì thấy mật khẩu, bấm lại thì ẩn', async () => {
  const field = a.ui.getByLabel(SECRET, { exact: true });
  const eye = a.ui.getByRole('button', { name: 'Hiện mật khẩu' });
  await field.fill('Mật khẩu 1');
  assert.equal(await field.getAttribute('type'), 'password');
  await eye.click();
  assert.equal(await field.getAttribute('type'), 'text');
  assert.equal(await field.inputValue(), 'Mật khẩu 1');
  await a.says(/tắt bộ gõ tiếng Việt/);
  if (process.env['WEBCRM_SHOTS']) await a.ui.screenshot({ path: `${process.env['WEBCRM_SHOTS']}/mat-khau.png` });
  await eye.click();
  assert.equal(await field.getAttribute('type'), 'password');
});
await test('đăng nhập lần đầu trên máy A: tài khoản tự có, dấu trang có sẵn được gửi đi', async () => {
  await a.add('tuoitre');
  await a.add('vaticannews');
  await a.signIn(EMAIL, 'ngan');
  await a.says(/ít nhất 8 ký tự\.$/);
  if (fake) assert.equal(await a.ui.getByRole('button', { name: /Gửi mã qua email/ }).count(), 0, 'máy chủ chưa gửi được thư');
  await picture(a.ui, '40-dang-nhap');
  await a.signIn();
  await enterCode(a.ui, EMAIL);
  await a.says(/Đã đồng bộ lúc/);
  await a.says(EMAIL);
});
await test('sai mật khẩu của tài khoản đã có thì báo rõ', async () => {
  await b.open();
  await b.setServer();
  await b.signIn(EMAIL, 'khong-dung-mat-khau');
  await b.says(/đã có tài khoản WebCRM nhưng mật khẩu không đúng/);
  await picture(b.ui, '43-sai-mat-khau');
});
await test('đăng nhập trên máy B: dấu trang hiện ngay trên thanh dấu trang', async () => {
  await b.add('rieng-may-b');
  await b.signIn();
  await b.onBar('tuoitre');
  await b.onBar('vaticannews');
  assert.deepEqual(await b.titles(), ['tuoitre', 'vaticannews', 'rieng-may-b']);
  await b.says(/Đã đồng bộ lúc/);
  await picture(b.ui, '41-da-dong-bo');
});
await test('thêm trên B tự gửi đi; A thấy khi đồng bộ', async () => {
  await b.add('them-tu-b');
  await until('B tự gửi', async () => { await a.now(); return (await a.titles()).includes('them-tu-b'); });
  await a.onBar('them-tu-b');
  assert.deepEqual(await a.titles(), await b.titles());
});
await test('xóa và đổi thứ tự trên A sang tới B', async () => {
  await a.ui.evaluate(async () => {
    const [bar] = await window.webcrm.bookmarks.tree();
    await window.webcrm.bookmarks.remove({ type: 'bookmark', id: bar!.children[1]!.id });
    await window.webcrm.bookmarks.move({ type: 'bookmark', id: bar!.children[3]!.id }, bar!.id, 0);
  });
  await a.now();
  await b.now();
  assert.deepEqual(await b.titles(), ['them-tu-b', 'tuoitre', 'rieng-may-b']);
});
await test('cửa sổ riêng tư không đăng nhập được; lịch sử và mật khẩu không bị gửi đi', async () => {
  const before = a.app.windows().length;
  await a.ui.evaluate(() => window.webcrm.command('new-private-window'));
  await until('cửa sổ riêng tư', async () => a.app.windows().length > before);
  const hidden = await until('giao diện riêng tư', async () => {
    for (const w of a.app.windows()) if (w !== a.ui && w.url().startsWith('webcrm://ui') && (await w.evaluate(() => window.webcrm.getState())).isPrivate) return w;
    return null;
  });
  const refused = await hidden.evaluate(() => window.webcrm.sync.signIn('x@example.com', 'x').then(() => '', String));
  assert.match(refused, /cửa sổ thường/);
  await hidden.evaluate(() => window.webcrm.command('close-window')).catch(() => undefined);
  if (!fake) return;
  const paths = new Set(fake.requests.map((r) => r.path.split('?')[0]));
  assert.deepEqual([...paths].sort(), ['/auth/v1/settings', '/auth/v1/signup', '/auth/v1/token', '/rest/v1/rpc/webcrm_push', '/rest/v1/webcrm_bookmarks']);
  assert.ok(fake.requests.filter((r) => r.path.startsWith('/rest')).every((r) => !r.body.includes(PASSWORD) && !r.headers['cookie']));
});
if (fake) {
  await test('máy chủ không trả lời hoặc đang tạm dừng: dấu trang vẫn dùng được, báo dễ hiểu, có lại thì gửi hết', async () => {
    fake.fail = -1;
    await a.add('khi-mat-mang');
    await a.onBar('khi-mat-mang');
    await a.now();
    await a.says(/Không kết nối được tới máy chủ đồng bộ/);
    await picture(a.ui, '42-may-chu-khong-tra-loi');
    fake.fail = 540;
    await a.now();
    await a.says(/đang tạm dừng/);
    assert.equal((await a.titles()).length, 4);
    fake.fail = 0;
    await a.now();
    await b.now();
    assert.ok((await b.titles()).includes('khi-mat-mang'));
    assert.equal((await a.state()).error, null);
  });
}
await test('mở lại khi không có mạng: dấu trang còn đủ; mật khẩu và mã đăng nhập không nằm trên đĩa ở dạng đọc được', async () => {
  const titles = await a.titles();
  await a.app.close();
  const files = readdirSync(a.folder, { recursive: true }).map((f) => join(a.folder, String(f))).filter((f) => statSync(f).isFile());
  for (const file of files) {
    const content = readFileSync(file);
    assert.ok(!content.includes(PASSWORD) && !content.includes('refreshToken'), file);
  }
  if (fake) fake.fail = -1;
  await a.start();
  assert.deepEqual(await a.titles(), titles);
  if (fake) fake.fail = 0;
  if (!a.keepsLogin) return console.log('  (máy thử không có chuỗi khóa: chưa kiểm được việc nhớ đăng nhập)');
  await a.now();
  const { email, status } = await a.state();
  assert.deepEqual([email, status], [EMAIL, 'synced']);
});
const barOf = (w: Page) => w.evaluate(async () => (await window.webcrm.bookmarks.tree())[0]!.children.map((c) => c.title));
await test('đăng xuất rồi người khác đăng nhập: có hồ sơ riêng, thanh dấu trang trống, không lẫn dữ liệu', async () => {
  await b.ui.getByRole('button', { name: 'Đăng xuất' }).click();
  await b.ui.getByLabel(SECRET, { exact: true }).waitFor();
  assert.equal((await b.state()).email, null);
  const mine = await b.titles();
  assert.ok(mine.length >= 3, 'dấu trang còn trên máy');
  await b.answer(0);
  await b.ui.getByLabel('Email').fill(`khac-${EMAIL}`);
  await b.ui.getByLabel(SECRET, { exact: true }).fill(PASSWORD);
  await b.ui.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await enterCode(b.ui, `khac-${EMAIL}`);
  const other = await b.other();
  assert.deepEqual(await barOf(other), []);
  assert.deepEqual(await b.asked(), [], 'không hỏi gộp');
  assert.deepEqual([(await b.state()).email, await b.titles()], [null, mine]);
  await b.says(/trong cửa sổ riêng/);
  assert.equal(await b.ui.getByLabel(SECRET, { exact: true }).inputValue(), '', 'không để lại mật khẩu trong ô');
  await other.evaluate(async () => {
    const [bar] = await window.webcrm.bookmarks.tree();
    await window.webcrm.bookmarks.addPage({ url: 'https://nguoi-khac.example/', title: 'nguoi-khac' }, bar!.id);
    await window.webcrm.sync.now();
  });
  // Chủ cũ đăng nhập lại từ cửa sổ của người kia thì về đúng hồ sơ của mình.
  await other.evaluate(() => window.webcrm.sync.signOut());
  assert.equal(await other.evaluate(([e, p]) => window.webcrm.sync.signIn(e!, p!), [EMAIL, PASSWORD]), 'elsewhere');
  assert.equal((await b.state()).email, EMAIL);
  assert.deepEqual([await b.titles(), await barOf(other)], [mine, ['nguoi-khac']]);
  assert.equal((await b.ui.evaluate(() => window.webcrm.profiles.list())).length, 2);
  await a.now();
  assert.ok(!(await a.titles()).includes('nguoi-khac'));
});
await a.app.close();
await b.app.close();

await test('máy chủ gắn sẵn trong bản cài: hiện thẳng ô đăng nhập, không hỏi địa chỉ', async () => {
  const c = await new Machine('may-c', makeApp({ url: URL_, key: KEY })).start();
  await c.open();
  await c.signIn();
  await c.onBar('tuoitre');
  assert.equal(await c.ui.getByText('Đổi máy chủ').count(), 0);
  await c.app.close();
});
await test('máy đang có dấu trang chưa thuộc ai: hỏi là của ai; của người khác thì để riêng, hủy thì không đổi gì', async () => {
  const d = await new Machine('may-d', makeApp({ url: URL_, key: KEY })).start();
  await d.add('cua-chu-may');
  await d.open();
  await d.answer(2);
  await d.signIn();
  await d.says('Đã hủy đăng nhập.');
  assert.match((await d.asked())[0]!, /^1 dấu trang đang có trên máy này là của /);
  assert.deepEqual([(await d.state()).email, await d.titles()], [null, ['cua-chu-may']]);
  await d.answer(1);
  await d.signIn();
  const other = await d.other();
  const titles = await barOf(other);
  assert.ok(titles.includes('tuoitre') && !titles.includes('cua-chu-may'));
  assert.deepEqual([(await d.state()).email, await d.titles()], [null, ['cua-chu-may']]);
  // Hồ sơ của tài khoản: avatar là chữ đầu của email; lấy được dấu trang còn nằm ở hồ sơ chưa thuộc ai.
  await other.getByRole('button', { name: new RegExp(`Đã đăng nhập ${EMAIL}`) }).waitFor();
  assert.equal(await d.ui.getByRole('button', { name: /Đã đăng nhập/ }).count(), 0);
  other.setDefaultTimeout(20_000);
  await other.evaluate(() => window.webcrm.command('open-settings'));
  await other.getByRole('button', { name: 'Đăng nhập, đồng bộ' }).click();
  await other.getByLabel('Trình duyệt', { exact: true }).selectOption({ label: 'Hồ sơ "Cá nhân" trên máy này (1 trang)' });
  await other.getByRole('button', { name: 'Nhập', exact: true }).click();
  await other.getByText(/Đã nhập 1 dấu trang/).waitFor();
  await other.getByRole('toolbar', { name: 'Thanh dấu trang' }).getByRole('button', { name: 'cua-chu-may' }).waitFor();
  await picture(other, '46-avatar-va-nhap');
  assert.deepEqual(await d.titles(), ['cua-chu-may'], 'chỉ chép, hồ sơ cũ giữ nguyên');
  // Chiều ngược lại thì không: dấu trang của một tài khoản không hiện ra cho hồ sơ khác.
  const offered = await d.ui.evaluate(() => window.webcrm.tools.importSources());
  assert.ok(!offered.some((s) => s.id.startsWith('profile:')));
  await d.app.close();
});
await test('mở lần đầu, chưa đăng nhập: tự lấy dấu trang của Edge, đúng một lần; đăng nhập đúng email đó thì không hỏi gì', async () => {
  const email = `mo-${EMAIL}`;
  const m = new Machine('may-m', makeApp({ url: URL_, key: KEY }));
  m.edge('nguoi-khac@example.com', ['cua-nguoi-khac'], 'Profile 1');
  m.edge(email, ['trang-edge-1', 'trang-edge-2']);
  await m.start();
  await m.onBar('trang-edge-1');
  await m.says(/Đã tự lấy dấu trang từ Microsoft Edge/);
  await picture(m.ui, '48-mo-lan-dau');
  assert.deepEqual(await m.titles(), ['trang-edge-1', 'trang-edge-2'], 'không lấy của hồ sơ Edge khác');
  // Xóa hết rồi mở lại thì không lấy lại.
  await m.ui.evaluate(async () => {
    const [bar] = await window.webcrm.bookmarks.tree();
    for (const { id } of bar!.children) await window.webcrm.bookmarks.remove({ type: 'bookmark', id });
  });
  await m.app.close();
  await m.start();
  assert.deepEqual(await m.titles(), []);
  await m.add('tu-them');
  await m.open();
  await m.signIn(email);
  await enterCode(m.ui, email);
  await m.says(/Đã đồng bộ lúc/);
  assert.deepEqual(await m.titles(), ['tu-them'], 'trang đã xóa không quay lại');
  assert.deepEqual(await m.asked(), []);
  await m.app.close();
});
await test('tài khoản mới: tự lấy dấu trang của Edge đang đăng nhập đúng email, không hỏi; Edge của người khác thì không lấy', async () => {
  const email = `edge-${EMAIL}`;
  const g = await new Machine('may-g', makeApp({ url: URL_, key: KEY })).start();
  g.edge(email.toUpperCase(), ['trang-edge-1', 'trang-edge-2']);
  g.edge('nguoi-khac@example.com', ['cua-nguoi-khac'], 'Profile 1');
  await g.open();
  await g.signIn(email);
  await enterCode(g.ui, email);
  await g.onBar('trang-edge-1');
  await g.says(/Đã tự lấy dấu trang từ Microsoft Edge/);
  await picture(g.ui, '47-tu-lay-dau-trang');
  assert.deepEqual(await g.titles(), ['trang-edge-1', 'trang-edge-2']);
  assert.deepEqual(await g.asked(), []);
  // Máy thứ hai thấy ngay, và không lấy lại từ Edge của máy đó dù cùng email.
  const h = await new Machine('may-h', makeApp({ url: URL_, key: KEY })).start();
  h.edge(email, ['trang-edge-1', 'da-xoa-o-tai-khoan']);
  await h.open();
  await h.signIn(email);
  await h.onBar('trang-edge-2');
  assert.deepEqual(await h.titles(), ['trang-edge-1', 'trang-edge-2']);
  await h.ui.getByRole('button', { name: 'Đăng xuất' }).click();
  await h.app.close();
  await g.app.close();
});
await test('tài khoản mới nhưng trình duyệt trên máy là của email khác: hỏi trước, chọn "Không lấy" thì để trống', async () => {
  const email = `hoi-${EMAIL}`;
  const k = await new Machine('may-k', makeApp({ url: URL_, key: KEY })).start();
  k.edge('nguoi-khac@example.com', ['cua-nguoi-khac']);
  await k.answer(1);
  await k.open();
  await k.signIn(email);
  await enterCode(k.ui, email);
  await until('hỏi', async () => (await k.asked()).length === 1);
  await k.says(/Đã đồng bộ lúc/);
  assert.deepEqual(await k.titles(), []);
  await k.app.close();
});
await test('nút Đồng bộ cạnh trợ lý AI: chọn Edge là dấu trang hiện trên thanh, thanh đang ẩn thì tự hiện', async () => {
  const p = await new Machine('may-p', makeApp({ url: URL_, key: KEY })).start();
  await p.add('trang-co-san');
  await p.ui.evaluate(() => window.webcrm.settings.set('bookmarks.showBar', false));
  p.edge('toi@example.com', ['trang-edge-p']);
  const button = p.ui.getByRole('button', { name: 'Đồng bộ dấu trang' });
  const [address, ai, own] = await Promise.all([p.ui.getByLabel('Thanh địa chỉ'), p.ui.getByRole('button', { name: 'Trợ lý AI' }), button].map((l) => l.boundingBox()));
  assert.ok(address!.width < 672 && ai!.x > address!.x + address!.width && own!.x > ai!.x && own!.x - ai!.x < 60);
  await button.click();
  const edge = p.ui.getByRole('button', { name: /Edge.*toi@example.com/ });
  await edge.waitFor();
  await p.ui.screenshot({ path: join(SHOTS, '50-nut-dong-bo.png') });
  await edge.click();
  await p.onBar('trang-edge-p');
  await p.onBar('trang-co-san');
  await p.says(/Đã nhập 1 dấu trang/);
  await p.ui.screenshot({ path: join(SHOTS, '51-da-hien-dau-trang.png') });
  await edge.click();
  await p.says(/Không có gì mới/);
  await p.app.close();
});
await test('ảnh chủ tài khoản: tự lấy của đúng email từ Edge, chọn ảnh khác được, bỏ thì về ảnh cũ; email khác thì chỉ có chữ cái', async () => {
  const email = `anh-${EMAIL}`;
  const q = await new Machine('may-q', makeApp({ url: URL_, key: KEY })).start();
  const photos = await q.app.evaluate(({ nativeImage }) => [[40, 120, 220], [200, 60, 40]].map(([r, g, b]) => {
    const pixels = Buffer.alloc(200 * 120 * 4);
    for (let i = 0; i < pixels.length; i += 4) pixels.set([b!, g!, r!, 255], i);
    return nativeImage.createFromBitmap(pixels, { width: 200, height: 120 }).toPNG().toString('base64');
  }));
  q.edge(email, ['trang-edge-q']);
  q.edgePhoto(Buffer.from(photos[0]!, 'base64'));
  const avatar = q.ui.getByRole('button', { name: /^Hồ sơ: / }).locator('img');
  assert.equal(await avatar.count(), 0);
  await q.open();
  await q.signIn(email);
  await enterCode(q.ui, email);
  await avatar.waitFor();
  const first = await avatar.getAttribute('src');
  assert.equal(await avatar.evaluate((i: HTMLImageElement) => i.naturalWidth), 96);
  await q.ui.screenshot({ path: join(SHOTS, '52-anh-tai-khoan.png') });
  const own = join(work, 'anh-toi.png');
  writeFileSync(own, Buffer.from(photos[1]!, 'base64'));
  const pick = (file: string) => q.app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
  writeFileSync(join(work, 'hong.png'), 'không phải ảnh');
  await pick(join(work, 'hong.png'));
  await q.ui.getByRole('button', { name: 'Chọn ảnh…' }).click();
  await q.says(/Không đọc được ảnh này/);
  assert.equal(await avatar.getAttribute('src'), first);
  await pick(own);
  await q.ui.getByRole('button', { name: 'Chọn ảnh…' }).click();
  await until('ảnh mới', async () => (await avatar.getAttribute('src')) !== first);
  await q.ui.getByRole('button', { name: 'Bỏ ảnh' }).click();
  await until('ảnh cũ', async () => (await avatar.getAttribute('src')) === first);
  await q.ui.getByRole('button', { name: 'Đăng xuất' }).click();
  await until('không còn ảnh', async () => (await avatar.count()) === 0);
  await q.app.close();

  const r = await new Machine('may-r', makeApp({ url: URL_, key: KEY })).start();
  r.edge('nguoi-khac@example.com', ['trang-la']);
  r.edgePhoto(Buffer.from(photos[0]!, 'base64'));
  await r.answer(1);
  await r.open();
  await r.signIn(email);
  await enterCode(r.ui, email);
  await r.says(/Đã đồng bộ lúc/);
  await r.says(/Không thấy ảnh của email này/);
  assert.equal((await r.state()).photo, null);
  await r.app.close();
});
if (fake) {
  await test('máy chủ bật Google: đăng nhập trong trình duyệt của máy, không cần mật khẩu, dấu trang tự có; hủy được', async () => {
    fake.google = `google-${EMAIL}`;
    const n = await new Machine('may-n', makeApp({ url: URL_, key: KEY })).start();
    n.edge(fake.google, ['trang-edge-1']);
    const opens = (follow: boolean) => n.app.evaluate(({ shell }, go) => {
      shell.openExternal = async (url) => { if (go) await fetch(url).then((r) => r.text()); };
    }, follow);
    await n.open();
    const button = n.ui.getByRole('button', { name: 'Đăng nhập bằng Google' });
    await button.waitFor();
    await picture(n.ui, '49-nut-google');
    assert.equal(await n.ui.getByRole('button', { name: 'Đăng nhập bằng Microsoft' }).count(), 0);
    await opens(false);
    await button.click();
    await n.ui.getByRole('button', { name: 'Hủy' }).click();
    await n.says('Đã hủy đăng nhập.');
    await opens(true);
    await button.click();
    await n.onBar('trang-edge-1');
    assert.equal((await n.state()).email, fake.google);
    await n.app.close();
    fake.google = null;
  });
}
if (fake || process.env['WEBCRM_SYNC_MAILBOX']) {
  const email = `ma-${EMAIL}`;
  const e = await new Machine('may-e', makeApp({ url: URL_, key: KEY })).start();
  const byCode = e.ui.getByRole('button', { name: /Gửi mã qua email/ });
  const code = e.ui.getByLabel('Mã trong email');
  const confirm = e.ui.getByRole('button', { name: 'Xác nhận' });
  await test('máy chủ gửi được thư: vào bằng mã, không cần mật khẩu, kể cả khi chưa có tài khoản; mã sai thì báo rõ', async () => {
    if (fake) fake.mail = true;
    await e.open();
    await byCode.waitFor();
    await picture(e.ui, '44-dang-nhap-bang-ma');
    await byCode.click();
    assert.equal(await code.count(), 0, 'chưa có email thì chưa gửi');
    await e.ui.getByLabel('Email').fill(email);
    await byCode.click();
    await e.says(new RegExp(`đã gửi mã tới ${email}`));
    await code.fill('000000');
    await confirm.click();
    await e.says(/Mã không đúng hoặc đã hết hạn/);
    await picture(e.ui, '45-nhap-ma');
    await code.fill(` ${await codeFor(email)} `);
    await confirm.click();
    await e.says(/Đã đồng bộ lúc/);
    assert.equal((await e.state()).email, email);
  });
  await test('đăng xuất rồi dùng mật khẩu sai: báo đã có tài khoản; email mới thì nhập mã là xong', async () => {
    await e.ui.getByRole('button', { name: 'Đăng xuất' }).click();
    await e.ui.getByLabel('Email').fill(email);
    await e.ui.getByLabel(SECRET, { exact: true }).fill(PASSWORD);
    await e.ui.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await e.says(/đã có tài khoản WebCRM/);
    await e.ui.getByLabel('Email').fill(`moi-${email}`);
    await e.ui.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await code.fill(await codeFor(`moi-${email}`));
    await confirm.click();
    await e.says(/trong cửa sổ riêng/);
  });
  await e.app.close();
}
fake?.close();
console.log(`${passed} đạt, ${failed} lỗi`);
process.exit(failed ? 1 : 0);
