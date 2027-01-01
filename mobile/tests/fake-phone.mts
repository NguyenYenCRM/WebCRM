/** Giao diện điện thoại chạy trong Chromium, với phần chạy trên máy được thay bằng bản giả. Dùng chung cho ui.mts và pages.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { reroute, startFakeAi } from '../../tests/support/fake-ai.mts';
import { FAKE_KEY, startFakeSupabase } from '../../tests/support/fake-supabase.mts';

export const shots = process.argv[2];
const dist = new URL('../ui/dist/', import.meta.url);
/** Các bộ ngôn ngữ "trên máy". */
export const models = new Map<string, Buffer>();
const server = createServer((req, res) => {
  const name = req.url === '/' ? 'index.html' : req.url!.slice(1);
  const model = name.startsWith('models/') ? models.get(name.slice(7)) : undefined;
  if (model) { res.end(model); return; }
  try {
    res.setHeader('Content-Type', name.endsWith('.html') ? 'text/html' : name.endsWith('.js') ? 'text/javascript' : name.endsWith('.wasm') ? 'application/wasm' : 'image/svg+xml');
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
        if (method === 'fetchText' && w['release'] && String(args['url']).startsWith('https://api.github.com/')) result = { ok: true, status: 200, text: JSON.stringify(w['release']) };
        if (method === 'updateFetch') result = true;
        if (method === 'lookup') result = [];
        if (method === 'dns' || method === 'authenticate') result = true;
        if (method.startsWith('file')) {
          const reply = (w as unknown as { files_(m: string, a: unknown): Promise<unknown> }).files_(method, args);
          return void reply.then((r) => {
            if (method === 'fileFetch') event({ type: 'received', id: args['id'], received: r, total: r });
            answer({ id, result: method === 'fileList' ? r : null });
          }, () => answer({ id, error: 'Không có mạng' }));
        }
        if (method === 'pagePost') (w as unknown as { toSite?(tab: unknown, text: unknown): void }).toSite?.(args['id'], args['text']);
        answer({ id, result });
        if (method === 'tabAccept') { w['accepted'] = true; page(args['id'], 'https://lua-dao.vn/'); }
        if (method === 'tabOpen' || method === 'tabLoad') page(args['id'], args['url']);
      }
    }
  });
}
export type Call = { method: string; args: Record<string, unknown> };
export const calls = (page: Page, method: string): Promise<Call[]> => page.evaluate((m) => (window as unknown as { calls: Call[] }).calls.filter((c) => c.method === m), method);
export const last = async (page: Page, method: string): Promise<Record<string, unknown>> => {
  await page.waitForFunction((m) => (window as unknown as { calls: { method: string }[] }).calls.some((c) => c.method === m), method);
  return (await calls(page, method)).at(-1)!.args;
};
export const emit = (page: Page, event: unknown): Promise<void> => page.evaluate((e) => (window as unknown as { event(e: unknown): void }).event(e), event);
export const saved = async (page: Page, name: string): Promise<any> => {
  await page.waitForTimeout(700);
  return JSON.parse(await page.evaluate((n) => (window as unknown as { files: Record<string, string> }).files[n] ?? 'null', name));
};

/** Đứng thay mọi máy chủ mà `request` gọi tới. */
export const ai = await startFakeAi();
export const sync = await startFakeSupabase();
type Sent = { url: string; method: string; headers: Record<string, string>; body: string | null; stream: boolean; id: string };
async function reach(page: Page, sent: Sent): Promise<{ status: number; text: string } | null> {
  const url = new URL(sent.url);
  if (url.host.endsWith('.supabase.co')) {
    const reply = await fetch(sync.url + url.pathname + url.search, { method: sent.method, headers: { ...sent.headers, apikey: FAKE_KEY }, body: sent.body }).catch(() => null);
    return reply && { status: reply.status, text: await reply.text() };
  }
  if (/^https:\/\/(1\.1\.1\.1|8\.8\.8\.8)\//.test(sent.url)) return { status: 200, text: JSON.stringify({ Answer: [{ type: 1, data: '93.184.215.14' }] }) };
  if (url.host === 'storage.googleapis.com') return { status: 200, text: download(sent.url).toString('utf8') };
  const reply = await fetch(reroute(sent.url, ai.url), { method: sent.method, headers: sent.headers, body: sent.body });
  const text = await reply.text();
  if (!sent.stream || !reply.ok) return { status: reply.status, text };
  for (const line of text.split(/(?<=\n)/)) await page.evaluate(([id, t]) => (window as unknown as { event(e: unknown): void }).event({ type: 'lines', id, text: t }), [sent.id, line] as const);
  return { status: reply.status, text: '' };
}

/** Bộ ngôn ngữ thật của Mozilla; giữ lại ở WEBCRM_MODELS cho lần chạy sau. */
const KEEP = process.env['WEBCRM_MODELS'] ?? join(tmpdir(), 'webcrm-models');
function download(url: string): Buffer {
  mkdirSync(KEEP, { recursive: true });
  const file = join(KEEP, new URL(url).pathname.split('/').slice(2).join('_'));
  if (!existsSync(file)) {
    execFileSync('curl', ['-sSf', '--retry', '3', '-o', `${file}.tai`, url]);
    renameSync(`${file}.tai`, file);
  }
  return readFileSync(file);
}
async function files_(method: string, args: { url: string; name: string }): Promise<unknown> {
  if (method === 'fileFetch') models.set(args.name, download(args.url));
  if (method === 'fileDelete') models.delete(args.name);
  return method === 'fileFetch' ? models.get(args.name)!.length : Object.fromEntries([...models].map(([name, data]) => [name, data.length]));
}

export const marks = async (page: Page): Promise<string[]> => (await saved(page, 'library')).nodes.filter((n: any) => n.kind === 'bookmark').map((n: any) => n.title);

const browser = await chromium.launch(process.env['CHROME'] ? { executablePath: process.env['CHROME'] } : { channel: 'chrome' });
let passed = 0;
export async function test(name: string, viewport: { width: number; height: number }, body: (page: Page) => Promise<void>, options: Partial<Parameters<typeof fakeNative>[0]> = {}): Promise<void> {
  // Chạy riêng vài bài khi đang sửa: ONLY='đăng nhập|máy thứ hai'
  if (process.env['ONLY'] && !new RegExp(process.env['ONLY']).test(name)) return;
  const context = await browser.newContext({ viewport, hasTouch: true, locale: 'vi-VN', deviceScaleFactor: 1 });
  await context.route((url) => !url.href.startsWith(base), (route) => route.abort());
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(4000);
  await page.exposeFunction('server', (sent: Sent) => reach(page, sent));
  await page.exposeFunction('files_', files_);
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
export const shot = async (page: Page, name: string): Promise<void> => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
export const PHONE = { width: 390, height: 800 };
export const TABLET = { width: 1180, height: 820 };
export const open = async (page: Page, text: string): Promise<void> => {
  await page.getByLabel('Địa chỉ hoặc từ khóa').click();
  await page.getByLabel('Địa chỉ hoặc từ khóa').fill(text);
  await page.keyboard.press('Enter');
};

export async function finish(): Promise<void> {
  await browser.close();
  sync.close();
  ai.close();
  server.close();
  console.log(`${passed} đạt`);
}
