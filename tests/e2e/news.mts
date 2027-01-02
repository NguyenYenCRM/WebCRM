/** Các ô tin RSS trên ứng dụng thật, với nguồn tin giả trả lời ngay trong session tin. Chạy cùng cách với run.mts. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-tin-'));

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;

let app!: ElectronApplication;
let ui!: Page;
const pageErrors: string[] = [];
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(probe).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const state = () => ui.evaluate(() => window.webcrm.getState());
async function start(): Promise<void> {
  app = await _electron.launch({ args: ['.', `--user-data-dir=${join(work, 'du-lieu')}`, '--no-proxy-server'], env, colorScheme: null });
  ui = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
  ui.setDefaultTimeout(20_000);
  ui.on('pageerror', (e) => pageErrors.push(e.message));
  ui.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
  await until('sẵn sàng', async () => (await state()).tabs.length > 0);
}
async function quit(): Promise<void> {
  const exited = new Promise((done) => app.process().once('exit', done));
  await app.evaluate(({ app }) => app.quit()).catch(() => undefined);
  await exited;
}
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 400));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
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
    await shot(`loi-cc-${failed}`).catch(() => undefined);
  }
}


/** Hình PNG 1x1 màu đỏ. */
const PNG = [...Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')];
/** Thay mạng của session tin bằng câu trả lời có sẵn. `down` là các địa chỉ đang lỗi. */
const serve = (down: string[], slow = '') => app.evaluate(({ session }, { down, slow, png }) => {
  const ses = session.fromPartition('webcrm-news');
  const calls: string[] = [];
  const asked: string[] = [];
  Object.assign(globalThis, { newsCalls: calls, newsAsked: asked });
  if (ses.protocol.isProtocolHandled('https')) ses.protocol.unhandle('https');
  ses.protocol.handle('https', (request) => {
    calls.push(request.headers.get('cookie') ?? '');
    const { host, pathname } = new URL(request.url);
    if (!/\/\d$/.test(pathname) && host !== 'i.ytimg.com') asked.push(request.url);
    if (host === 'hinh.vn') {
      if (pathname === '/svg') return new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', { headers: { 'content-type': 'image/svg+xml' } });
      return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
    }
    // Bài số 3 không có hình trong RSS, chỉ có ở trang bài viết.
    if (pathname.endsWith('/3')) return new Response('<meta property="og:image" content="https://hinh.vn/bai.png">', { headers: { 'content-type': 'text/html' } });
    if (host === slow) return new Promise<Response>(() => undefined);
    if (down.includes(host)) return new Response('x', { status: 503 });
    // Kênh YouTube: mỗi kênh một video, mã lấy từ cuối mã kênh.
    if (host === 'www.youtube.com') {
      const id = new URL(request.url).searchParams.get('channel_id')!.slice(-11);
      return new Response(`<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"><entry><yt:videoId>${id}</yt:videoId><title>Video ${id}</title><link rel="alternate" href="https://www.youtube.com/watch?v=${id}"/><published>${new Date(Date.now() - 1_800_000).toISOString()}</published></entry></feed>`, { headers: { 'content-type': 'text/xml' } });
    }
    if (host === 'i.ytimg.com') return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
    const items = Array.from({ length: 9 }, (_, i) => `<item><title><![CDATA[${i === 0 ? '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script>' : ''}Tin ${i} ${host}${pathname}]]></title>
      <link>${i === 1 ? 'javascript:window.hacked=1' : `https://${host}${pathname}/${i}`}</link><pubDate>${new Date(Date.now() - (i + 1) * 3_600_000).toUTCString()}</pubDate>${i === 3 || i === 5 ? '' : `<enclosure type="image/png" url="https://hinh.vn/${i === 4 ? 'svg' : i}"/>`}</item>`);
    return new Response(`<rss version="2.0"><channel><title>Kênh</title>${items.join('')}</channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } });
  });
}, { down, slow, png: PNG });
const calls = () => app.evaluate(() => (globalThis as unknown as { newsCalls: string[] }).newsCalls);
const NAMES = ['Giáo hội', 'Việt Nam', 'Quốc tế', 'Sức khỏe', 'Kinh tế', 'Công nghệ', 'Giáo dục', 'Thể thao'];
const column = (name: string) => ui.getByRole('region', { name: `Tin ${name}` });
const reload = async (): Promise<void> => {
  await ui.getByRole('button', { name: 'Làm mới' }).click();
  await ui.getByRole('button', { name: 'Làm mới' }).waitFor();
};

await start();

await test('không có mạng: báo rõ ở mọi ô', async () => {
  await serve(['www.vaticannews.va', 'www.giaophanbaria.org', 'www.tonggiaophanhanoi.org', 'tonggiaophanhue.org', 'giaophanbacninh.org', 'tuoitre.vn', 'www.vietnamplus.vn', 'vnexpress.net', 'thanhnien.vn', 'dantri.com.vn', 'vietnamnet.vn', 'suckhoedoisong.vn', 'www.rfa.org', 'feeds.bbci.co.uk', 'www.rfi.fr', 'rss.dw.com', 'feeds.npr.org', 'flipboard.com', 'www.snopes.com', 'www.youtube.com']);
  await reload();
  for (const name of NAMES) await column(name).getByText('Chưa lấy được tin').waitFor();
});
await test('tám ô xếp hai hàng, ngay dưới ngày giờ, tin mới nhất trước', async () => {
  await serve([]);
  await reload();
  const clock = (await ui.getByRole('main').locator('time').boundingBox())!;
  const boxes = await Promise.all(NAMES.map(async (n) => (await column(n).boundingBox())!));
  assert.deepEqual(boxes.map((b) => b.y), boxes.map((_, i) => boxes[i < 4 ? 0 : 4]!.y), 'mỗi hàng bốn ô');
  assert.ok(boxes[4]!.y > boxes[0]!.y);
  assert.ok(boxes.every((b, i) => i % 4 === 0 || b.x > boxes[i - 1]!.x) && boxes[0]!.y > clock.y + clock.height);
  assert.equal(await column('Quốc tế').getByRole('listitem').count(), 6);
  await column('Quốc tế').getByRole('listitem').first().getByText('30 phút trước').waitFor();
  await column('Quốc tế').getByRole('listitem').nth(1).getByText('1 giờ trước').waitFor();
  assert.deepEqual(await column('Quốc tế').getByRole('listitem').evaluateAll((rows) => rows.map((r) => !!r.querySelector('[aria-label="Có video"]'))), [true, false, false, false, true, false], 'cứ bốn chỗ có một video');
  const sources = await column('Quốc tế').getByRole('listitem').allInnerTexts();
  assert.ok(new Set(sources.map((t) => /([^\n]+) · /.exec(t)![1])).size >= 4, 'sáu tin đầu từ nhiều nguồn');
  await shot('28-tin-moi');
  await ui.getByRole('button', { name: 'Xem thêm tin' }).click();
  assert.equal(await column('Quốc tế').getByRole('listitem').count(), 20);
  await ui.getByRole('button', { name: 'Thu gọn' }).click();
  assert.ok((await calls()).every((c) => c === ''), 'không gửi cookie');
});
await test('mỗi tin có hình; tin không có hình dùng được thì hiện biểu tượng', async () => {
  const rows = column('Giáo hội').getByRole('listitem');
  const loaded = (i: number) => rows.nth(i).locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
  // Các nguồn xen kẽ nhau nên nhận ra bài bằng số thứ tự trong tiêu đề.
  await ui.getByRole('button', { name: 'Xem thêm tin' }).click();
  const titles = await rows.locator('.line-clamp-3').allInnerTexts();
  const at = (n: number) => titles.findIndex((t) => t.startsWith(`Tin ${n} `));
  for (const n of [2, 3]) {
    await rows.nth(at(n)).scrollIntoViewIfNeeded();
    await until(`hình của bài ${n}`, () => loaded(at(n)));
  }
  for (const n of [4]) {
    await rows.nth(at(n)).scrollIntoViewIfNeeded();
    await until(`biểu tượng của bài ${n}`, async () => await rows.nth(at(n)).locator('img').count() === 0 && await rows.nth(at(n)).locator('svg').count() === 1);
  }
  assert.ok((await calls()).every((c) => c === ''), 'không gửi cookie khi tải hình');
  await ui.getByRole('button', { name: 'Thu gọn' }).click();
  assert.equal(await ui.evaluate(() => fetch('/news-image/khong-co').then((r) => r.status)), 204, 'chỉ tải hình có trong danh sách');
});
await test('HTML và script trong tin không chạy, liên kết javascript bị bỏ', async () => {
  assert.equal(await column('Giáo hội').locator('script, img:not([src^="/news-image/"])').count(), 0);
  assert.equal(await ui.evaluate(() => (window as unknown as { hacked?: number }).hacked), undefined);
  const news = await ui.evaluate(() => window.webcrm.news.list(false));
  assert.ok(news.flatMap((c) => c.items).every((i) => i.url.startsWith('https://')));
});
await test('một nguồn lỗi: giữ tin cũ và nói rõ nguồn nào', async () => {
  await serve(['tuoitre.vn']);
  await reload();
  await column('Sức khỏe').getByText('Chưa cập nhật được: Tuổi Trẻ').waitFor();
  await ui.getByRole('button', { name: 'Xem thêm tin' }).click();
  await column('Sức khỏe').getByText('Tuổi Trẻ ·').first().waitFor();
  await ui.getByRole('button', { name: 'Thu gọn' }).click();
});
await test('một trang không trả lời thì không bắt người đọc chờ hết giờ', async () => {
  await serve([], 'feeds.bbci.co.uk');
  const ms = await ui.evaluate(async () => { const t = performance.now(); await window.webcrm.news.list(true); return performance.now() - t; });
  assert.ok(ms > 2_500 && ms < 6_000, `hiện tin sau ${Math.round(ms)} ms`);
  const world = async () => (await ui.evaluate(() => window.webcrm.news.list(false))).find((c) => c.id === 'world')!;
  await until('ghi nhận trang lỗi', async () => (await world()).failed.includes('BBC Tiếng Việt'), 12_000);
  assert.ok((await world()).items.some((i) => i.source === 'BBC Tiếng Việt'), 'còn tin cũ');
});
await test('bấm tin có video thì xem ngay, đóng lại thì dừng; chỉ gọi YouTube khi bấm', async () => {
  await app.evaluate(({ session }) => {
    const ses = session.fromPartition('webcrm-ui');
    (globalThis as unknown as { played: string[] }).played = [];
    ses.protocol.handle('https', (request) => {
      (globalThis as unknown as { played: string[] }).played.push(request.url);
      return new Response('<meta charset="utf-8"><title>Trình phát</title><button onclick="location.href=\'https://la.vn/\'">đi</button><a target="_blank" href="https://la.vn/">lạ</a><p>đang phát</p>', { headers: { 'content-type': 'text/html' } });
    });
  });
  const played = () => app.evaluate(() => (globalThis as unknown as { played: string[] }).played);
  const count = async () => (await state()).tabs.length;
  const before = await count();
  assert.equal((await played()).length, 0);
  await column('Quốc tế').getByRole('button').first().click();
  const dialog = ui.getByRole('dialog');
  const player = dialog.locator('iframe').contentFrame();
  await player.getByText('đang phát').waitFor();
  assert.match((await played())[0]!, /^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}\?/);
  const box = (await dialog.locator('iframe').boundingBox())!;
  assert.ok(box.width >= 480 && box.height >= 270, 'đủ cỡ YouTube yêu cầu');
  await shot('29-xem-video');
  assert.equal(await player.locator('body').evaluate(() => typeof (window as unknown as { webcrm?: unknown }).webcrm), 'undefined', 'trình phát không chạm được vào ứng dụng');
  await player.getByRole('link').click();
  await player.getByRole('button').click();
  await new Promise((r) => setTimeout(r, 400));
  // Chính sách nội dung của giao diện chặn khung chuyển trang và ghi việc đó vào bảng điều khiển.
  const blocked = pageErrors.findIndex((e) => e.includes('frame-src'));
  assert.ok(blocked >= 0, 'khung không chuyển được sang trang khác');
  pageErrors.splice(blocked, 1);
  assert.ok((await played()).every((u) => !u.includes('la.vn')) && await count() === before, 'trình phát không dẫn đi nơi khác');
  await dialog.getByRole('button', { name: 'Đóng' }).click();
  await until('đã dừng', async () => await ui.locator('iframe').count() === 0);
  await app.evaluate(({ session }) => session.fromPartition('webcrm-ui').protocol.unhandle('https'));
});
await test('bấm tin mở đúng bài', async () => {
  const first = (await ui.evaluate(() => window.webcrm.news.list(false)))[0]!.items[1];
  await column('Giáo hội').getByRole('button').nth(1).click();
  await until('địa chỉ', async () => (await state()).tabs.some((t) => t.url === first!.url));
});
await test('tự làm mới sau 2 phút, chỉ hỏi vài địa chỉ của mỗi trang, không đổi danh sách khi đang dùng chuột', async () => {
  const asked = () => app.evaluate(() => (globalThis as unknown as { newsAsked: string[] }).newsAsked);
  /** Cho đồng hồ của main chạy tới trước. */
  const later = (ms: number) => app.evaluate((_, ms) => { const now = Date.now; Date.now = () => now() + ms; }, ms);
  const perHost = (urls: string[]) => Math.max(...Object.values(urls.reduce<Record<string, number>>((all, u) => ({ ...all, [new URL(u).host]: (all[new URL(u).host] ?? 0) + 1 }), {})));
  await ui.evaluate(() => window.webcrm.news.list(true));
  await ui.clock.install();
  await ui.evaluate(() => window.webcrm.command('new-tab'));
  await column('Thể thao').getByRole('listitem').first().waitFor();
  const updated = ui.getByText('tự làm mới mỗi 2 phút');
  await updated.waitFor();
  const first = await updated.innerText();
  await serve([]);
  await ui.clock.runFor(60_000);
  assert.equal((await asked()).length, 0, 'chưa tới lượt thì không gọi mạng');
  await later(20 * 60_000);
  await column('Kinh tế').hover();
  await ui.clock.runFor(58_000);
  const box = (await column('Kinh tế').boundingBox())!;
  let steps = 0;
  const move = () => ui.mouse.move(box.x + 20 + (steps++ % 50), box.y + 10);
  await move();
  await ui.clock.runFor(3_000);
  await until('đã hỏi nguồn', async () => { await move(); return (await asked()).length > 10; });
  for (let i = 0; i < 10; i++) { await move(); await new Promise((r) => setTimeout(r, 100)); }
  assert.ok(perHost(await asked()) <= 2, `một trang bị hỏi ${perHost(await asked())} địa chỉ`);
  assert.equal(await updated.innerText(), first, 'chuột vừa động thì chưa đổi');
  await ui.clock.runFor(5_000);
  await until('đã đổi', async () => (await updated.innerText()) !== first);
  await ui.clock.resume();
});
await test('tắt trong cài đặt thì không gọi mạng nữa', async () => {
  await ui.evaluate(() => window.webcrm.settings.set('newTab.news', false));
  await serve([]);
  await ui.evaluate(() => window.webcrm.command('new-tab'));
  await ui.getByRole('button', { name: 'Tùy chỉnh' }).waitFor();
  assert.equal(await ui.getByRole('region', { name: 'Tin mới' }).count(), 0);
  assert.equal((await calls()).length, 0);
});
await test('giao diện không báo lỗi', async () => assert.deepEqual(pageErrors, []));

await quit();
rmSync(work, { recursive: true, force: true });
console.log(`\n${passed} đạt, ${failed} lỗi`);
process.exit(failed ? 1 : 0);
