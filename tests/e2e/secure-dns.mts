/** Mở trang bị chặn DNS trên ứng dụng thật: máy chủ DNS bảo mật giả trả lời, còn DNS của máy không biết tên này. Chạy cùng cách với run.mts; cần openssl. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type Page } from 'playwright-core';
import { makeBlocklist } from '../fixtures/blocklist.ts';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-dns-'));
const userData = join(work, 'du-lieu');
mkdirSync(userData);
writeFileSync(join(userData, 'blocklist.bin'), makeBlocklist({ danger: ['xau.test'], adult: ['x.test'], gambling: ['y.test'] }));
const [key, cert] = [join(work, 'k.pem'), join(work, 'c.pem')];
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=thu'], { stdio: 'ignore' });

/** Chỉ DNS bảo mật biết các tên này. */
const isKnown = (name: string): boolean => /^(bi-chan|khac|moi|xau)\.test$/.test(name);
const resolved: string[] = [];
const doh = createSecureServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const parts: Buffer[] = [];
  req.on('data', (part: Buffer) => parts.push(part));
  req.on('end', () => {
    const query = Buffer.concat(parts);
    if (query.length < 17) return void res.writeHead(400).end();
    const labels: string[] = [];
    let at = 12;
    while (query[at]) {
      labels.push(query.toString('latin1', at + 1, at + 1 + query[at]!));
      at += query[at]! + 1;
    }
    const name = labels.join('.');
    resolved.push(name);
    const answers = isKnown(name) && query.readUInt16BE(at + 1) === 1;
    const head = Buffer.from(query.subarray(0, 12));
    head.writeUInt16BE(isKnown(name) ? 0x8180 : 0x8183, 2);
    head.writeUInt16BE(1, 4);
    head.writeUInt16BE(answers ? 1 : 0, 6);
    head.writeUInt32BE(0, 8);
    const record = answers ? Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 127, 0, 0, 1]) : Buffer.alloc(0);
    res.writeHead(200, { 'content-type': 'application/dns-message' }).end(Buffer.concat([head, query.subarray(12, at + 5), record]));
  });
});
const site = createServer((req, res) => void res.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><title>Trang ${req.headers.host}</title><h1>Đã mở được</h1>`));
for (const server of [doh, site]) await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const [dohPort, port] = [doh, site].map((s) => (s.address() as AddressInfo).port);

async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 12_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(probe).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;
const app = await _electron.launch({ args: ['.', `--user-data-dir=${userData}`, '--no-proxy-server', '--ignore-certificate-errors'], env, colorScheme: null });
const ui: Page = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
ui.setDefaultTimeout(20_000);
const pageErrors: string[] = [];
ui.on('pageerror', (e) => pageErrors.push(e.message));
const state = () => ui.evaluate(() => window.webcrm.getState());
await until('sẵn sàng', async () => (await state()).tabs.length > 0);

// Thay máy chủ thật bằng máy chủ giả; mọi phần còn lại là mã của ứng dụng.
await app.evaluate(({ app, session }, { server, known }) => {
  const seen = { modes: [] as string[], asked: [] as string[] };
  Object.assign(globalThis, { seen });
  const configure = app.configureHostResolver.bind(app);
  app.configureHostResolver = (options) => {
    seen.modes.push(options.secureDnsMode!);
    configure({ ...options, secureDnsServers: options.secureDnsServers?.length ? [server] : [] });
  };
  const fromPartition = session.fromPartition.bind(session);
  session.fromPartition = (name, options) => name !== 'webcrm-dns' ? fromPartition(name, options) : ({
    fetch: async (url: string) => {
      const host = new URL(url).searchParams.get('name')!;
      seen.asked.push(host);
      return Response.json({ Status: 0, Answer: known.includes(host) ? [{ type: 1, data: '93.184.216.34' }] : [] });
    }
  }) as never;
}, { server: `https://127.0.0.1:${dohPort}/dns-query`, known: ['bi-chan.test', 'khac.test', 'xau.test'] });
const seen = () => app.evaluate(() => (globalThis as unknown as { seen: { modes: string[]; asked: string[] } }).seen);
const active = async () => { const s = await state(); return s.tabs.find((t) => t.id === s.activeTabId)!; };
const go = (url: string) => ui.evaluate((u) => window.webcrm.navigate(u), url);
const opened = (host: string) => until(`trang ${host}`, async () => { const t = await active(); return !t.loading && !t.error && t.title === `Trang ${host}:${port}`; });
const set = (value: string) => ui.evaluate((v) => window.webcrm.settings.set('privacy.secureDns', v as 'auto'), value);
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 400));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
const failed = (host: string) => until(`lỗi ${host}`, async () => { const t = await active(); return t.url.includes(host) && t.error?.kind === 'network' && t.error.dns !== 'checking' ? t.error : null; });

let passed = 0;
let broken = 0;
async function test(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    passed++;
    console.log(`✓ ${name}`);
  } catch (error) {
    broken++;
    console.log(`✗ ${name}\n  ${error instanceof Error ? error.message.split('\n').slice(0, 6).join('\n  ') : String(error)}`);
    await shot(`loi-dns-${broken}`).catch(() => undefined);
  }
}

await test('tắt: trang bị chặn hiện trang lỗi, không hỏi ra ngoài', async () => {
  await set('off');
  await go(`http://bi-chan.test:${port}/`);
  assert.equal((await failed('bi-chan.test')).dns, undefined);
  assert.deepEqual(await seen(), { modes: [], asked: [] });
});
await test('tự động: gõ sai tên thì vẫn báo lỗi, không đổi DNS', async () => {
  await set('auto');
  await go(`http://go-sai.test:${port}/`);
  await failed('go-sai.test');
  assert.deepEqual((await seen()).modes, []);
});
await test('trang xấu vẫn bị chặn trước khi hỏi DNS', async () => {
  await go(`http://xau.test:${port}/`);
  await until('chặn', async () => (await active()).error?.category === 'danger');
  assert.ok(!(await seen()).asked.includes('xau.test'));
});
await test('tự động: trang bị chặn DNS tự mở được, có thông báo', async () => {
  await go(`http://bi-chan.test:${port}/`);
  await opened('bi-chan.test');
  assert.deepEqual((await seen()).modes, ['secure']);
  await ui.getByText('WebCRM mở lại bằng DNS bảo mật').waitFor();
  await shot('70-mo-trang-bi-chan-dns');
  await go(`http://khac.test:${port}/`);
  await opened('khac.test');
  assert.ok(!(await seen()).asked.includes('khac.test'));
});
await test('tắt lại thì trang bị chặn trở lại, Luôn dùng thì mở ngay', async () => {
  await set('off');
  // Tên chưa mở lần nào, vì Chromium còn giữ kết nối tới trang cũ.
  await go(`http://moi.test:${port}/`);
  await failed('moi.test');
  await set('always');
  await ui.evaluate(() => window.webcrm.command('reload'));
  await opened('moi.test');
  assert.deepEqual((await seen()).modes, ['secure', 'automatic', 'secure']);
});
await test('có lựa chọn trong Cài đặt', async () => {
  await ui.evaluate(() => window.webcrm.command('open-settings'));
  await ui.getByRole('button', { name: 'Riêng tư và bảo mật' }).click();
  const choice = ui.getByLabel('DNS bảo mật');
  assert.equal(await choice.inputValue(), 'always');
  await choice.selectOption('auto');
  await until('đã lưu', async () => (await seen()).modes.at(-1) === 'automatic');
  await shot('71-cai-dat-dns');
});
await test('giao diện không có lỗi', async () => assert.deepEqual(pageErrors, []));

const exited = new Promise((done) => app.process().once('exit', done));
await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
await exited;
doh.close();
site.close();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${broken} hỏng`);
process.exit(broken ? 1 : 0);
