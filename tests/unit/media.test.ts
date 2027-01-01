import { describe, expect, it } from 'vitest';
import { classify, videoPage } from '../../electron/main/media/classify';
import { explain, planOptions, safeFileName } from '../../electron/main/media/formats';
import { decodeRequest, encodeRequest, workFolder } from '../../electron/main/media/media-download';
import { readYouTube, youTubeId } from '../../electron/main/media/youtube';
import { checksumOf, toolFiles } from '../../electron/main/media/tool-list';

const seen = (url: string, initiator: string, contentType = '') => classify({ url: `https://a.vn/${url}`, initiator, contentType });

describe('nhận ra video', () => {
  it('phân biệt file, danh sách phát và mẩu ghép', () => {
    expect(seen('a.mp4?t=1', 'video')).toBe('file');
    expect(seen('stream/9', 'video', 'video/mp4')).toBe('file');
    expect(seen('master.m3u8', 'xmlhttprequest', 'text/plain')).toBe('manifest');
    expect(seen('x', 'fetch', 'application/vnd.apple.mpegurl; charset=utf-8')).toBe('manifest');
    expect(seen('v.mpd', 'fetch')).toBe('manifest');
    expect(seen('seg-1.ts', 'fetch', 'video/mp2t')).toBeNull();
    expect(seen('range.mp4', 'fetch', 'video/mp4')).toBeNull();
    expect(seen('poster.jpg', 'video', 'image/jpeg')).toBeNull();
    expect(classify({ url: 'blob:https://a.vn/1', initiator: 'video', contentType: 'video/mp4' })).toBeNull();
  });
  it('YouTube: chỉ trang xem video', () => {
    expect(videoPage('https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(videoPage('https://m.youtube.com/shorts/abc')).toBe(true);
    expect(videoPage('https://www.youtube.com/')).toBe(false);
    expect(videoPage('https://vnexpress.net/')).toBeNull();
  });
});

const v = (id: string, height: number, vcodec: string, tbr: number, more = {}) => ({ format_id: id, ext: vcodec.startsWith('vp') ? 'webm' : 'mp4', vcodec, acodec: 'none', width: Math.round((height * 16) / 9), height, tbr, filesize: tbr * 1000, ...more });
const FORMATS = [
  { format_id: 'sb0', ext: 'mhtml', vcodec: 'none', acodec: 'none' },
  { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 129, filesize: 1000 },
  { format_id: '251', ext: 'webm', vcodec: 'none', acodec: 'opus', abr: 135, filesize: 1100 },
  { format_id: '251-dub', ext: 'webm', vcodec: 'none', acodec: 'opus', abr: 160, language_preference: -10 },
  v('137', 1080, 'avc1.640028', 4000), v('248', 1080, 'vp9', 2500), v('313', 2160, 'vp9', 15000), v('136', 720, 'avc1.4d401f', 1500)
];

describe('danh sách độ phân giải', () => {
  it('mỗi độ phân giải một dòng, ưu tiên H.264 và tiếng gốc', () => {
    const plan = planOptions({ duration: 80, formats: FORMATS });
    expect(plan.map((p) => `${p.option.label} ${p.option.detail}`)).toEqual(['2160p WEBM', '1080p MP4', '720p MP4', 'Bản gốc M4A', 'MP3 192 kbps MP3', 'MP3 128 kbps MP3']);
    expect(plan[0]!.recipe.format).toMatch(/^313\+251\//);
    expect(plan[1]!.recipe.format).toMatch(/^137\+140\//);
    expect(plan[1]!.option).toMatchObject({ bytes: 4_001_000, approximate: false });
    expect(plan[5]!.option.bytes).toBe(1_280_000);
  });
  it('video dọc gọi theo cạnh ngắn; luồng HLS có sẵn tiếng', () => {
    const plan = planOptions({ duration: 10, formats: [{ format_id: 'hls-1', ext: 'mp4', protocol: 'm3u8_native', vcodec: 'avc1', acodec: 'mp4a', width: 1080, height: 1920, tbr: 800 }] });
    expect(plan[0]!.option).toEqual({ kind: 'video', label: '1080p', detail: 'MP4', bytes: 1_000_000, approximate: true });
    expect(plan[0]!.recipe.format).toMatch(/^hls-1\/bv/);
    expect(plan[1]!.recipe).toMatchObject({ format: 'hls-1/ba/b', mp3: 192 });
  });
  it('bỏ qua tiếng Dolby, âm thanh vòm và bản DRC; MP3 từ luồng có hình lấy bản nhẹ', () => {
    const audio = (id: string, acodec: string, abr: number, audio_channels = 2) => ({ format_id: id, ext: 'm4a', vcodec: 'none', acodec, abr, audio_channels });
    const [video] = planOptions({ formats: [v('299', 1080, 'avc1', 3500), audio('140', 'mp4a.40.2', 129), audio('140-drc', 'mp4a.40.2', 130), audio('328', 'ec-3', 384, 6), audio('258', 'mp4a.40.2', 388, 6)] });
    expect(video!.recipe.format).toMatch(/^299\+140\//);
    const muxed = [240, 480, 1080].map((h) => ({ ...v(`h${h}`, h, 'avc1', h * 3), acodec: 'mp4a.40.2' }));
    expect(planOptions({ formats: muxed }).at(-1)!.recipe.format).toBe('h480/ba/b');
  });
  it('không đưa ra định dạng có khóa bản quyền, không hứa MP3 khi video không tiếng', () => {
    expect(planOptions({ formats: FORMATS.map((f) => ({ ...f, has_drm: true })) })).toEqual([]);
    expect(planOptions({ formats: [v('1', 480, 'avc1', 500)] }).map((p) => p.option.label)).toEqual(['480p']);
  });
});

describe('danh sách có ngay từ trang YouTube', () => {
  const f = (itag: number, mime: string, more = {}) => ({ itag, mime, width: 1280, height: 720, rate: 1_000_000, bytes: 5000, skip: false, ...more });
  const page = (more = {}) => [{ id: 'abcdefghijk', title: 'Thánh ca', seconds: 60, live: false, formats: [
    f(18, 'video/mp4; codecs="avc1.42001E, mp4a.40.2"', { width: 640, height: 360 }), f(136, 'video/mp4; codecs="avc1.4d401f"'), f(247, 'video/webm; codecs="vp9"'),
    f(140, 'audio/mp4; codecs="mp4a.40.2"', { channels: 2 }), f(141, 'audio/mp4; codecs="mp4a.40.2"', { skip: true }), 'rác', f(1, 'text/html')], ...more }];
  it('dùng chung cách gộp với yt-dlp', () => {
    const info = readYouTube(page(), 'abcdefghijk')!;
    expect(info).toMatchObject({ title: 'Thánh ca', duration: 60 });
    expect(planOptions(info).map((p) => `${p.option.label} ${p.recipe.format}`)).toEqual([
      '720p 136+140/bv*[height<=720]+ba/b[height<=720]', '360p 18/bv*[height<=360]+ba/b[height<=360]', 'Bản gốc 140/ba[ext=m4a]/ba', 'MP3 192 kbps 140/ba/b', 'MP3 128 kbps 140/ba/b'
    ]);
  });
  it('bỏ qua video khác, buổi phát trực tiếp và câu trả lời hỏng', () => {
    expect(readYouTube(page(), 'khac0000000')).toBeNull();
    expect(readYouTube(page({ live: true }), 'abcdefghijk')).toBeNull();
    for (const raw of [null, 'x', [null], [{ id: 'abcdefghijk' }], page({ formats: [] })]) expect(readYouTube(raw, 'abcdefghijk')).toBeNull();
  });
  it('lấy mã video từ địa chỉ', () => {
    expect(youTubeId('https://www.youtube.com/watch?list=x&v=abcdefghijk&t=3')).toBe('abcdefghijk');
    expect(youTubeId('https://m.youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(youTubeId('https://youtube.com.xau.vn/watch?v=abcdefghijk')).toBeNull();
    expect(youTubeId('https://www.youtube.com/')).toBeNull();
  });
});

describe('tải', () => {
  it('tên file an toàn trên mọi hệ máy', () => {
    expect(safeFileName('Thánh lễ: Chúa nhật? <HD> ', '1080p', 'mp4')).toBe('Thánh lễ Chúa nhật HD (1080p).mp4');
    expect(safeFileName('../../etc/passwd', '', 'mp4')).toBe('etc passwd.mp4');
    expect(safeFileName('CON', '', 'mp3')).toBe('_CON.mp3');
    expect(safeFileName('  ', '', 'a/../b')).toBe('video.ab');
    expect(Buffer.byteLength(safeFileName('ệ'.repeat(400), '1080p', 'mp4'))).toBeLessThan(220);
  });
  it('cất và đọc lại yêu cầu tải', () => {
    const request = { url: 'https://a.vn/x?y=1', format: '137+140/bv*[height<=1080]+ba/b', mp3: null, entry: 2, referrer: 'https://a.vn/', bytes: 5 };
    expect(decodeRequest({ urlChain: encodeRequest(request) })).toEqual(request);
    expect(decodeRequest({ urlChain: ['https://a.vn/x'] })).toBeNull();
    expect(workFolder('/t', request)).toBe(workFolder('/t', { ...request, bytes: 9 }));
    expect(workFolder('/t', request)).not.toBe(workFolder('/t', { ...request, mp3: 128 }));
  });
  it('giải thích lỗi bằng tiếng Việt', () => {
    expect(explain('ERROR: This video is DRM protected')).toContain('khóa bản quyền');
    expect(explain("ERROR: Sign in to confirm you're not a bot. Use --cookies")).toContain('xác minh');
    expect(explain('ERROR: Private video. Sign in if you have access')).toContain('đăng nhập');
    expect(explain('ERROR: Unsupported URL: https://a.vn')).toContain('Không tìm thấy');
    expect(explain('<urlopen error [Errno -2]>')).toContain('mạng');
  });
  it('có công cụ cho đủ các hệ máy, đều qua HTTPS và có mã kiểm tra', () => {
    for (const [platform, arch, release] of [['win32', 'x64', '10.0.19045'], ['darwin', 'arm64', '23.0.0'], ['darwin', 'x64', '22.0.0']] as const) {
      const files = toolFiles(platform, arch, release)!;
      expect(files.map((f) => f.tool)).toEqual(['yt-dlp', 'ffmpeg', 'js']);
      for (const f of files) expect(f.url.startsWith('https://github.com/') && (f.tool === 'yt-dlp' ? f.sha256 === null : /^[0-9a-f]{64}$/.test(f.sha256!))).toBe(true);
    }
    expect(toolFiles('darwin', 'x64', '19.6.0')!.map((f) => f.tool)).toEqual(['yt-dlp', 'ffmpeg']);
    expect(toolFiles('linux', 'x64', '6.8')!.map((f) => f.tool)).toEqual(['yt-dlp', 'js']);
    expect(toolFiles('linux', 'arm64', '6')).toBeNull();
    expect(checksumOf(`${'a'.repeat(64)}  yt-dlp\n${'b'.repeat(64)}  yt-dlp.exe\n`, 'yt-dlp.exe')).toBe('b'.repeat(64));
  });
});
