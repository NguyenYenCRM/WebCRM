/**
 * Tải video và MP3 trên ứng dụng thật. Chạy cùng cách với run.mts, cần ffmpeg trong PATH để tạo video mẫu.
 * WEBCRM_MEDIA_TOOLS=<thư mục media-tools đã cài> để khỏi tải lại; nếu không, ứng dụng tự cài từ GitHub khi mở bảng lần đầu.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const SHOTS = process.env['WEBCRM_SHOTS'] ?? join(tmpdir(), 'webcrm-shots');
mkdirSync(SHOTS, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'webcrm-media-'));
const saved = join(work, 'tai-ve');
const userData = join(work, 'du-lieu');
const web = join(work, 'web');
mkdirSync(saved);
mkdirSync(web);
const tools = process.env['WEBCRM_MEDIA_TOOLS'];

/** Video mẫu 12 giây có tiếng. */
const make = (height: number, args: string[]): void => void execFileSync('ffmpeg', [
  '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${Math.round((height * 16) / 18) * 2}x${height}:r=25:d=12`, '-f', 'lavfi', '-i', 'sine=440:d=12',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '50', '-c:a', 'aac', '-shortest', ...args
], { cwd: web });
for (const h of [720, 480]) make(h, ['-movflags', '+faststart', `v${h}.mp4`]);
for (const h of [480, 240]) make(h, ['-hls_time', '2', '-hls_playlist_type', 'vod', '-hls_segment_filename', `h${h}-%d.ts`, `h${h}.m3u8`]);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=1', '-frames:v', '1', 'bia.png'], { cwd: web });
const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=854x480,CODECS="avc1.42c01e,mp4a.40.2"\nh480.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=600000,RESOLUTION=426x240,CODECS="avc1.42c015,mp4a.40.2"\nh240.m3u8\n';

const VIDEO = '<video controls muted autoplay width=640>';
const PAGES: Record<string, [string, string]> = {
  '/': ['Trang chữ', '<p>Không có video</p>'],
  '/hai-nguon': ['Thánh lễ: Chúa nhật', `${VIDEO.replace('>', ' poster="/bia.png">')}<source src="/v720.mp4" size="720" type="video/mp4"><source src="/v480.mp4" size="480" type="video/mp4"></video>`],
  // Như các trình phát HLS: mã trang nạp danh sách phát, thẻ video chỉ thấy blob:.
  '/hls': ['Bài giảng tuần này', `${VIDEO}</video><script>fetch('/master.m3u8').then(r=>r.text()).then(()=>fetch('/v480.mp4')).then(r=>r.blob()).then(b=>document.querySelector('video').src=URL.createObjectURL(b))</script>`],
  '/cham': ['Luồng chậm', `${VIDEO}</video><script>fetch('/cham.m3u8').then(()=>fetch('/v480.mp4')).then(r=>r.blob()).then(b=>document.querySelector('video').src=URL.createObjectURL(b))</script>`],
  '/nhung': ['Trang nhúng', '<iframe src="/khung" width=700 height=420 allow="autoplay"></iframe>'],
  '/khung': ['Khung', `${VIDEO}<source src="/rieng/v480.mp4"></video>`],
  '/khoa': ['Phim có khóa', `${VIDEO}</video><script>(async()=>{const v=document.querySelector('video');
    const a=await navigator.requestMediaKeySystemAccess('org.w3.clearkey',[{initDataTypes:['cenc'],videoCapabilities:[{contentType:'video/mp4;codecs="avc1.42E01E"'}]}]);
    await v.setMediaKeys(await a.createMediaKeys());v.src='/v480.mp4'})()</script>`]
};
const hash = (data: Buffer): string => createHash('sha256').update(data).digest('hex');
let slow = 0;
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://x');
  const found = PAGES[pathname];
  if (found) return void res.setHeader('content-type', 'text/html; charset=utf-8').end(`<!doctype html><title>${found[0]}</title><h1>${found[0]}</h1>${found[1]}`);
  if (pathname === '/master.m3u8') return void res.setHeader('content-type', 'application/vnd.apple.mpegurl').end(master);
  if (pathname === '/cham.m3u8') return void res.setHeader('content-type', 'application/vnd.apple.mpegurl').end(readFileSync(join(web, 'h480.m3u8'), 'utf8').replace(/h480-/g, 'cham/h480-'));
  if (pathname.startsWith('/rieng/') && !req.headers.referer?.endsWith('/khung')) return void res.writeHead(403).end();
  const file = join(web, pathname.split('/').at(-1)!);
  if (!existsSync(file)) return void res.writeHead(404).end();
  const data = readFileSync(file);
  const type = file.endsWith('.mp4') ? 'video/mp4' : file.endsWith('.png') ? 'image/png' : file.endsWith('.ts') ? 'video/mp2t' : 'application/vnd.apple.mpegurl';
  const [, from, to] = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '') ?? [];
  const start = Number(from ?? 0);
  const end = to ? Math.min(Number(to), data.length - 1) : data.length - 1;
  const send = (): void => void res.writeHead(from ? 206 : 200, {
    'content-type': type, 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(from ? { 'content-range': `bytes ${start}-${end}/${data.length}` } : {})
  }).end(data.subarray(start, end + 1));
  if (pathname.startsWith('/cham/')) { slow++; setTimeout(send, 2500); } else send();
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k))) as Record<string, string>;
const proxy = process.env['HTTPS_PROXY'];
if (tools) cpSync(tools, join(userData, 'media-tools'), { recursive: true });

let app!: ElectronApplication;
let ui!: Page;
const pageErrors: string[] = [];
async function start(): Promise<void> {
  app = await _electron.launch({ args: ['.', `--user-data-dir=${userData}`, proxy && !tools ? `--proxy-server=${proxy}` : '--no-proxy-server'], env, colorScheme: null });
  ui = await until('giao diện', () => app.windows().find((w) => w.url().startsWith('webcrm://ui')));
  ui.setDefaultTimeout(20_000);
  ui.on('pageerror', (e) => pageErrors.push(e.message));
  ui.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
  await until('sẵn sàng', async () => (await state()).tabs.length > 0);
}
async function until<T>(what: string, probe: () => Promise<T | false | undefined | null> | T | false | undefined | null, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve(probe()).catch(() => null);
    if (value) return value as T;
    if (Date.now() > end) throw new Error(`Quá thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}
const state = () => ui.evaluate(() => window.webcrm.getState());
const active = async () => { const s = await state(); return s.tabs.find((t) => t.id === s.activeTabId)!; };
const visit = async (path: string, title: string): Promise<void> => {
  await ui.evaluate((u) => window.webcrm.navigate(u), base + path);
  await until(title, async () => { const t = await active(); return t.title === title && !t.loading; });
};
const shot = async (name: string): Promise<void> => {
  await new Promise((r) => setTimeout(r, 300));
  if (process.platform === 'linux') execFileSync('import', ['-window', 'root', join(SHOTS, `${name}.png`)]);
};
const downloads = async () => (await ui.evaluate(() => window.webcrm.downloads.list(''))).items;
const button = () => ui.getByRole('button', { name: 'Tải video hoặc âm thanh của trang này' }).or(ui.getByTitle('Tải video hoặc âm thanh của trang này'));
const dialog = () => ui.getByRole('dialog', { name: 'Tải video' });
const option = (name: string) => dialog().getByRole('button', { name, exact: true });
const finished = (name: string) => until(`tải xong ${name}`, async () => (await downloads()).some((d) => d.fileName === name && d.state === 'completed'), 40_000);
/** Dòng mô tả luồng của ffmpeg, ví dụ "Video: h264 ... 854x480". */
const streams = (name: string): string => spawnSync('ffmpeg', ['-hide_banner', '-i', join(saved, name)], { encoding: 'utf8' }).stderr;
const temp = () => (existsSync(join(userData, 'media-temp')) ? readdirSync(join(userData, 'media-temp')) : []);
/** Mở bảng và chờ tìm xong. */
const openList = async (): Promise<void> => {
  await button().click({ timeout: 8000 });
  await dialog().waitFor();
  await dialog().getByRole('status').waitFor({ state: 'detached', timeout: 60_000 });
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
    await shot(`loi-tv-${failed}`).catch(() => undefined);
  }
}
await start();
await ui.evaluate(() => window.webcrm.downloads.list(''));
await app.evaluate(({ dialog }, folder) => {
  dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [folder] })) as never;
}, saved);
await ui.evaluate(() => window.webcrm.downloads.chooseDirectory());

await test('trang không có video thì không có nút', async () => {
  await visit('/', 'Trang chữ');
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal((await state()).media.found, false);
  assert.equal(await button().count(), 0);
});
/** Trang xem video giả ở đúng địa chỉ YouTube, trả lời như trình phát thật. Các địa chỉ khác vẫn đi ra mạng thật. */
const PLAYER = { videoDetails: { videoId: 'webcrm-thu1', title: 'Thánh ca thử', lengthSeconds: '60' }, streamingData: {
  formats: [{ itag: 18, mimeType: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"', width: 640, height: 360, bitrate: 500000, audioChannels: 2 }],
  adaptiveFormats: [{ itag: 136, mimeType: 'video/mp4; codecs="avc1.4d401f"', width: 1280, height: 720, bitrate: 1500000, contentLength: '9000000' },
    { itag: 140, mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 130000, contentLength: '970000', audioChannels: 2 }] } };
await test('YouTube: danh sách có ngay từ trang, không đợi bộ tải; chọn sớm thì tải khi cài xong', async () => {
  await app.evaluate(({ webContents }, player) => {
    const { session } = webContents.getAllWebContents().find((w) => !w.getURL().startsWith('webcrm://ui'))!;
    const html = `<!doctype html><title>Thánh ca thử - YouTube</title><div id="movie_player"></div><script>document.getElementById('movie_player').getPlayerResponse = () => (${JSON.stringify(player)})</script>`;
    session.protocol.handle('https', (request) => new URL(request.url).hostname === 'www.youtube.com'
      ? new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }) : session.fetch(request, { bypassCustomProtocolHandlers: true }));
  }, PLAYER);
  await ui.evaluate(() => window.webcrm.navigate('https://www.youtube.com/watch?v=webcrm-thu1'));
  await button().click({ timeout: 8000 });
  await option('Tải 720p MP4').waitFor({ timeout: 3000 });
  await shot('36-youtube');
  for (const name of ['Tải 360p MP4', 'Tải Bản gốc M4A', 'Tải MP3 192 kbps', 'Tải MP3 128 kbps']) assert.equal(await option(name).count(), 1, name);
  if (!tools) {
    await dialog().getByRole('progressbar').waitFor();
    assert.equal((await state()).media.tools.status, 'installing');
    await option('Tải 360p MP4').click();
    assert.equal((await downloads()).length, 0, 'chưa cài xong thì chưa tải');
    // Video giả nên lượt tải sẽ hỏng; ở đây chỉ cần biết nó tự bắt đầu.
    const item = await until('tự tải khi cài xong', async () => (await downloads())[0], 180_000);
    assert.equal(item.fileName, 'Thánh ca thử (360p).mp4');
    await until('yt-dlp trả lời', async () => (await downloads())[0]!.state !== 'progressing', 60_000);
    rmSync(join(userData, 'media-temp'), { recursive: true, force: true });
  } else await ui.keyboard.press('Escape');
  await dialog().waitFor({ state: 'detached' });
  await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => !w.getURL().startsWith('webcrm://ui'))!.session.protocol.unhandle('https'));
});
await test('trang có video: nút tự hiện, liệt kê các độ phân giải và tải đúng file', async () => {
  await visit('/hai-nguon', 'Thánh lễ: Chúa nhật');
  await openList();
  await option('Tải 720p MP4').waitFor();
  await option('Tải 480p MP4').waitFor();
  assert.match((await dialog().getByRole('button', { expanded: true }).locator('img').getAttribute('src'))!, /^data:image\/png;base64,/);
  await shot('33-tai-video');
  await option('Tải 480p MP4').click();
  const name = 'Thánh lễ Chúa nhật (480p).mp4';
  await finished(name);
  assert.equal(hash(readFileSync(join(saved, name))), hash(readFileSync(join(web, 'v480.mp4'))));
});
await test('luồng HLS: thấy 480p, 240p và MP3, tải đúng độ phân giải', async () => {
  await visit('/hls', 'Bài giảng tuần này');
  await openList();
  await shot('35-do-phan-giai');
  assert.equal(await dialog().getByRole('listitem').count(), 4);
  await option('Tải 240p MP4').click();
  await finished('Bài giảng tuần này (240p).mp4');
  const info = streams('Bài giảng tuần này (240p).mp4');
  assert.match(info, /Video: h264.*x240/);
  assert.match(info, /Audio: aac/);
  assert.match(info, /Duration: 00:00:12/);
  assert.deepEqual(temp(), []);
});
await test('tải MP3 từ luồng và từ file video', async () => {
  await visit('/', 'Trang chữ');
  await visit('/hls', 'Bài giảng tuần này');
  await openList();
  await option('Tải MP3 128 kbps').click();
  await finished('Bài giảng tuần này.mp3');
  assert.match(streams('Bài giảng tuần này.mp3'), /Audio: mp3.*128 kb\/s/);
  await visit('/hai-nguon', 'Thánh lễ: Chúa nhật');
  await openList();
  await option('Tải MP3 192 kbps').click();
  await finished('Thánh lễ Chúa nhật.mp3');
  assert.match(streams('Thánh lễ Chúa nhật.mp3'), /Audio: mp3.*192 kb\/s/);
});
await test('video trong khung nhúng, máy chủ đòi đúng nơi nhúng', async () => {
  await visit('/nhung', 'Trang nhúng');
  await openList();
  await option('Tải 480p MP4').click();
  await finished('Trang nhúng.mp4');
  await openList();
  assert.equal(hash(readFileSync(join(saved, 'Trang nhúng.mp4'))), hash(readFileSync(join(web, 'v480.mp4'))));
  await option('Tải MP3 128 kbps').click();
  await finished('Trang nhúng.mp3');
});
await test('video có khóa bản quyền: nói rõ, không đưa lựa chọn nào', async () => {
  await visit('/khoa', 'Phim có khóa');
  await openList();
  await dialog().getByText('Video này có khóa bản quyền nên không tải được.').waitFor();
  assert.equal(await dialog().getByRole('listitem').count(), 0);
  await ui.keyboard.press('Escape');
});
await test('tạm dừng, tiếp tục, hủy thì dọn phần dở', async () => {
  await visit('/cham', 'Luồng chậm');
  await openList();
  await option('Tải Chất lượng gốc MP4').or(option('Tải 480p MP4')).first().click();
  const current = async () => (await downloads())[0]!;
  await until('đang tải', async () => (await current()).receivedBytes > 0, 20_000);
  await ui.evaluate((id) => window.webcrm.downloads.run('pause', id), (await current()).id);
  assert.equal((await current()).state, 'paused');
  await new Promise((r) => setTimeout(r, 3000));
  const before = slow;
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(slow, before, 'đã thật sự ngừng tải');
  await ui.evaluate((id) => window.webcrm.downloads.run('resume', id), (await current()).id);
  await until('tải tiếp', () => slow > before, 10_000);
  await ui.evaluate((id) => window.webcrm.downloads.run('cancel', id), (await current()).id);
  assert.equal((await current()).state, 'cancelled');
  await until('dọn', () => temp().length === 0);
});
await test('thoát giữa chừng rồi mở lại, bấm Tiếp tục thì tải nối', async () => {
  await visit('/', 'Trang chữ');
  await visit('/cham', 'Luồng chậm');
  await openList();
  await option('Tải Chất lượng gốc MP4').or(option('Tải 480p MP4')).first().click();
  await until('đang tải', async () => (await downloads())[0]!.receivedBytes > 0, 20_000);
  await new Promise((r) => setTimeout(r, 400));
  await app.close();
  const before = slow;
  assert.equal(temp().length, 1);
  await start();
  const d = (await downloads())[0]!;
  assert.equal(d.state, 'interrupted');
  await ui.evaluate((id) => window.webcrm.downloads.run('resume', id), d.id);
  await finished(d.fileName);
  assert.match(streams(d.fileName), /Duration: 00:00:12/);
  assert.ok(slow - before < 6, `chỉ tải phần còn thiếu, đã xin ${slow - before} mẩu`);
  assert.deepEqual(temp(), []);
});
await test('giao diện không báo lỗi', async () => assert.deepEqual(pageErrors, []));

console.log(`\n${passed} đạt, ${failed} lỗi`);
await app.close().catch(() => undefined);
server.close();
process.exit(failed ? 1 : 0);
