/** Cập nhật qua GitHub, với câu trả lời của GitHub được giả lập ngay trong ứng dụng. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-cap-nhat-'));
const downloads = join(work, 'tai-xuong');
mkdirSync(downloads);
const REPO = 'ten/webcrm-tai-ve';
const FILE = 'WebCRM-9.0.0-Ubuntu.deb';
const CONTENT = 'nội dung bộ cài '.repeat(5000);

/** Thư mục ứng dụng chỉ khác bản thật ở tên kho. */
function makeApp(updateRepository: string): string {
  const root = mkdtempSync(join(work, 'app-'));
  for (const name of ['out', 'build', ...(existsSync('vendor') ? ['vendor'] : [])]) symlinkSync(resolve(name), join(root, name));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ ...JSON.parse(readFileSync('package.json', 'utf8')), updateRepository }));
  return root;
}
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;
let app!: ElectronApplication;
let ui!: Page;
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null>, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe().catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
async function start(repository: string): Promise<void> {
  app = await _electron.launch({ args: [makeApp(repository), `--user-data-dir=${mkdtempSync(join(work, 'du-lieu-'))}`, '--no-proxy-server'], env, colorScheme: null });
  ui = await until('giao diện', async () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
  ui.setDefaultTimeout(20_000);
  await until('sẵn sàng', async () => (await ui.evaluate(() => window.webcrm.getState())).tabs.length > 0);
  await app.evaluate(({ app, shell }, folder) => {
    app.setPath('downloads', folder);
    shell.showItemInFolder = (path) => void ((globalThis as never as { shown: string }).shown = path);
  }, downloads);
  await ui.evaluate(() => window.webcrm.command('open-settings'));
  await ui.getByRole('button', { name: 'Giới thiệu và cập nhật' }).click();
  await ui.getByText('WebCRM By Nguyễn Yên CRM', { exact: true }).waitFor();
}
interface Fake { status?: number; version?: string; asset?: Record<string, unknown>; body?: string }
/** Mọi yêu cầu https của phần cập nhật đi vào đây, không ra mạng. */
async function github({ status = 200, version = '9.0.0', asset = {}, body = CONTENT }: Fake): Promise<void> {
  const release = {
    tag_name: `v${version}`, body: 'Sửa lỗi và thêm tính năng.',
    assets: [{
      name: FILE.replace('9.0.0', version), size: Buffer.byteLength(CONTENT), digest: `sha256:${createHash('sha256').update(CONTENT).digest('hex')}`,
      browser_download_url: `https://github.com/${REPO}/releases/download/v${version}/${FILE}`, ...asset
    }]
  };
  await app.evaluate(({ session }, { status, release, body }) => {
    const { protocol } = session.fromPartition('webcrm-updates');
    const seen: { url: string; headers: string }[] = [];
    (globalThis as never as { seen: unknown }).seen = seen;
    if (protocol.isProtocolHandled('https')) protocol.unhandle('https');
    protocol.handle('https', (request) => {
      seen.push({ url: request.url, headers: JSON.stringify([...request.headers]) });
      return request.url.startsWith('https://api.github.com/') ? new Response(JSON.stringify(release), { status }) : new Response(body);
    });
  }, { status, release, body });
}
const seen = () => app.evaluate(() => (globalThis as never as { seen: { url: string; headers: string }[] }).seen);
const check = () => ui.getByRole('button', { name: 'Kiểm tra ngay' }).click();
const says = (text: string | RegExp) => ui.getByRole('status').getByText(text).first().waitFor();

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

await start('');
await test('chưa có kho GitHub: nói rõ, không có nút nào', async () => {
  await ui.getByText('chưa gắn với kho GitHub nào').waitFor();
  assert.equal(await ui.getByRole('button', { name: 'Kiểm tra ngay' }).count(), 0);
});
await app.close();

await start(REPO);
await test('đang dùng bản mới nhất; chỉ hỏi đúng kho, không gửi cookie hay thông tin riêng', async () => {
  await github({ version: '0.0.1' });
  await check();
  await says('Bạn đang dùng bản mới nhất');
  const requests = await seen();
  assert.deepEqual(requests.map((r) => r.url), [`https://api.github.com/repos/${REPO}/releases/latest`]);
  assert.doesNotMatch(requests[0]!.headers, /cookie|authorization/i);
});
await test('kho chưa có bản phát hành, GitHub giới hạn, bản mới thiếu file cho máy này', async () => {
  await github({ status: 404 }); await check(); await says('Kho GitHub chưa có bản phát hành nào.');
  await github({ status: 403 }); await check(); await says(/giới hạn số lần hỏi/);
  await github({ asset: { name: 'khac.zip' } }); await check(); await says(/chưa có file cho máy này/);
});
const folder = () => app.evaluate(({ app }) => `${app.getPath('userData')}/updates`);
const held = async () => existsSync(await folder()) ? readdirSync(await folder()) : [];
const button = (name: string) => ui.getByRole('button', { name, exact: true });
const allow = (on: boolean) => ui.evaluate((value) => window.webcrm.settings.set('general.checkUpdates', value), on);

await test('đã tắt tự cập nhật: chỉ báo có bản mới, không tải', async () => {
  await allow(false);
  await github({});
  await check();
  await says('Có bản mới 9.0.0');
  await ui.getByText('Sửa lỗi và thêm tính năng.').waitFor();
  assert.equal((await seen()).length, 1);
});
await test('file tải về sai nội dung thì bị xóa', async () => {
  await github({ body: CONTENT.replace('nội', 'nôi') });
  await button('Tải bản mới').click();
  await says(/không khớp với bản trên GitHub/);
  assert.deepEqual(await held(), []);
  await allow(true);
});
await test('tự tải khi thấy bản mới và báo ở mọi trang; chưa đụng tới thư mục Tải xuống', async () => {
  await github({});
  await ui.getByRole('button', { name: 'Chung', exact: true }).click();
  await ui.evaluate(() => window.webcrm.updates.check());
  await ui.getByText('Có bản WebCRM mới: 9.0.0').waitFor();
  await button('Xem').click();
  await says('Đã tải xong bản 9.0.0');
  assert.deepEqual(await held(), [FILE]);
  assert.deepEqual(readdirSync(downloads), []);
});
await test('máy không tự cài được: đưa file ra Tải xuống, hướng dẫn cài, mở thư mục', async () => {
  await button('Mở thư mục chứa file').click();
  await until('mở thư mục', async () => await app.evaluate(() => (globalThis as never as { shown?: string }).shown) === join(downloads, FILE));
  assert.equal(readFileSync(join(downloads, FILE), 'utf8'), CONTENT);
  await ui.getByText(`sudo apt install "./${FILE}"`).waitFor();
});
await test('kiểm tra lại khi đã có bản chờ cài thì không tải lại', async () => {
  await github({});
  await ui.evaluate(() => window.webcrm.updates.check());
  await says('Đã tải xong bản 9.0.0');
  assert.equal((await seen()).length, 1);
});
await test('bản đó bị rút lại thì không cài nữa; ra bản mới hơn thì tải bản mới hơn', async () => {
  await github({ version: '0.0.1' });
  await ui.evaluate(() => window.webcrm.updates.check());
  await says('Bạn đang dùng bản mới nhất');
  await github({ version: '9.0.1' });
  await ui.evaluate(() => window.webcrm.updates.check());
  await says('Đã tải xong bản 9.0.1');
  assert.deepEqual(await held(), [FILE.replace('9.0.0', '9.0.1')]);
});
await test('file đã tải bị sửa thì không dùng', async () => {
  writeFileSync(join(await folder(), FILE.replace('9.0.0', '9.0.1')), 'bị sửa');
  await button('Mở thư mục chứa file').click();
  await says(/không còn nguyên vẹn/);
});
await test('Ubuntu: hỏi mật khẩu, bấm Hủy thì giữ nguyên, nhập đúng thì cài đúng file rồi mở lại cùng tab', async () => {
  // Lệnh hỏi mật khẩu giả, trả lời theo nội dung file "tra-loi".
  const bin = join(work, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'pkexec'), `#!/bin/sh\n[ "$1" = --version ] && exit 0\nprintf '%s\\n' "$@" > "${work}/lenh"\nexit "$(cat "${work}/tra-loi")"\n`, { mode: 0o755 });
  writeFileSync(join(work, 'tra-loi'), '126');
  await app.evaluate(({ app }, path) => {
    process.env['PATH'] = `${path}:${process.env['PATH']}`;
    Object.defineProperty(app, 'isPackaged', { value: true });
    app.relaunch = () => void ((globalThis as never as { relaunched: boolean }).relaunched = true);
    const quit = app.quit.bind(app);
    app.quit = () => void (app.quit = quit);
  }, bin);
  await button('Tải bản mới').click();
  await ui.getByText(/Ubuntu sẽ hỏi mật khẩu của máy/).waitFor();
  await ui.screenshot({ path: join(SHOTS, '30-cap-nhat.png') });
  await button('Cài ngay').click();
  await says('Chưa cài vì bạn chưa nhập mật khẩu.');
  writeFileSync(join(work, 'tra-loi'), '0');
  await button('Cập nhật WebCRM ngay').click();
  await until('mở lại', () => app.evaluate(() => (globalThis as never as { relaunched?: boolean }).relaunched));
  const command = readFileSync(join(work, 'lenh'), 'utf8').trim().split('\n');
  assert.deepEqual(command.slice(-2), [join(await folder(), FILE.replace('9.0.0', '9.0.1')), createHash('sha256').update(CONTENT).digest('hex')]);
  const record = JSON.parse(readFileSync(join(await folder(), 'dang-cai.json'), 'utf8')) as { version: string; reopen: string[] };
  assert.equal(record.version, '9.0.1');
  assert.equal(record.reopen.length, 1);
});
await app.close();
console.log(`${passed} đạt, ${failed} lỗi`);
process.exit(failed ? 1 : 0);
