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
await test('có bản mới: hiện ghi chú và thông báo dẫn tới mục cập nhật', async () => {
  await github({});
  await check();
  await says('Có bản mới 9.0.0');
  await ui.getByText('Sửa lỗi và thêm tính năng.').waitFor();
  await ui.getByRole('button', { name: 'Chung', exact: true }).click();
  await ui.getByText('Có bản WebCRM mới: 9.0.0').waitFor();
  await ui.getByRole('button', { name: 'Xem', exact: true }).click();
  await says('Có bản mới 9.0.0');
});
await test('file tải về sai nội dung thì bị xóa', async () => {
  await github({ body: CONTENT.replace('nội', 'nôi') });
  await ui.getByRole('button', { name: 'Tải bản mới' }).click();
  await says(/không khớp với bản trên GitHub/);
  assert.deepEqual(readdirSync(downloads), []);
});
await test('tải đúng: lưu vào Tải xuống, hướng dẫn cài, mở thư mục', async () => {
  await github({});
  await check();
  await ui.getByRole('button', { name: 'Tải bản mới' }).click();
  await says('Đã tải xong bản 9.0.0');
  assert.deepEqual(readdirSync(downloads), [FILE]);
  assert.equal(readFileSync(join(downloads, FILE), 'utf8'), CONTENT);
  await ui.getByText(`sudo apt install "./${FILE}"`).waitFor();
  await ui.screenshot({ path: join(SHOTS, '30-cap-nhat.png') });
  await ui.getByRole('button', { name: 'Mở thư mục chứa file' }).click();
  await until('mở thư mục', async () => await app.evaluate(() => (globalThis as never as { shown?: string }).shown) === join(downloads, FILE));
});
await test('file đã tải bị sửa thì không mở', async () => {
  writeFileSync(join(downloads, FILE), 'bị sửa');
  await ui.getByRole('button', { name: 'Mở thư mục chứa file' }).click();
  await says(/không còn nguyên vẹn/);
  await ui.getByRole('button', { name: 'Tải bản mới' }).waitFor();
});
await app.close();
console.log(`${passed} đạt, ${failed} lỗi`);
process.exit(failed ? 1 : 0);
