import type { WebContents } from 'electron';
import type { ToolFormat, ToolInfo } from './formats';

const TIMEOUT_MS = 1500;
const VIDEO_ID = /(?:[?&]v=|\/(?:shorts|live|embed)\/)([\w-]{11})(?![\w-])/;

/** Hỏi trình phát của trang. Trang đổi video mà không tải lại, nên ưu tiên trình phát hơn dữ liệu lúc mở trang. */
const SCRIPT = `(() => {
  const players = ['movie_player', 'shorts-player'].map((id) => document.getElementById(id));
  const answers = players.map((p) => p && p.getPlayerResponse && p.getPlayerResponse()).concat(window.ytInitialPlayerResponse);
  return answers.filter((r) => r && r.videoDetails && r.streamingData).slice(0, 3).map(({ videoDetails: d, streamingData: s }) => ({
    id: d.videoId, title: d.title, seconds: Number(d.lengthSeconds), live: !!(d.isLive || d.isUpcoming),
    formats: [].concat(s.formats || [], s.adaptiveFormats || []).slice(0, 200).map((f) => ({
      itag: f.itag, mime: f.mimeType, width: f.width, height: f.height, rate: f.bitrate, bytes: Number(f.contentLength),
      channels: f.audioChannels, skip: !!(f.isDrc || f.drmFamilies || (f.audioTrack && !f.audioTrack.audioIsDefault)) }))
  }));
})()`;

/** Danh sách chất lượng có ngay từ trang đang mở, trong lúc yt-dlp chưa cài hoặc chưa trả lời. */
export async function previewYouTube(contents: WebContents, url: string): Promise<ToolInfo | null> {
  const id = youTubeId(url);
  if (!id || contents.isDestroyed()) return null;
  const timeout = new Promise<null>((done) => setTimeout(done, TIMEOUT_MS, null));
  return readYouTube(await Promise.race([contents.executeJavaScript(SCRIPT).catch(() => null), timeout]), id);
}

export function youTubeId(url: string): string | null {
  if (!URL.canParse(url) || !/^(www\.|m\.|music\.)?youtube\.com$/.test(new URL(url).hostname)) return null;
  return VIDEO_ID.exec(url)?.[1] ?? null;
}

const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/** Câu trả lời do website kiểm soát, nên chỉ nhận đúng kiểu. Mã itag của YouTube cũng là mã định dạng của yt-dlp. */
export function readYouTube(raw: unknown, id: string): ToolInfo | null {
  const answer = (Array.isArray(raw) ? raw as unknown[] : []).find((r): r is Record<string, unknown> => typeof r === 'object' && r !== null && (r as Record<string, unknown>)['id'] === id);
  if (!answer || answer['live'] === true || !Array.isArray(answer['formats'])) return null;
  const formats = (answer['formats'] as unknown[]).slice(0, 200).flatMap((value): ToolFormat[] => {
    if (typeof value !== 'object' || value === null) return [];
    const f = value as Record<string, unknown>;
    const [, kind, container, list = ''] = /^(video|audio)\/(mp4|webm); codecs="([\w., -]+)"$/.exec(String(f['mime'])) ?? [];
    if (!kind || !Number.isInteger(f['itag']) || f['skip'] === true) return [];
    const codecs = list.split(',').map((c) => c.trim());
    const isVideo = kind === 'video';
    return [{
      format_id: String(f['itag']), ext: isVideo || container === 'webm' ? container! : 'm4a',
      vcodec: isVideo ? codecs[0]! : 'none', acodec: isVideo ? codecs[1] ?? 'none' : codecs[0]!,
      width: number(f['width']), height: number(f['height']), tbr: number(f['rate']) / 1000, filesize: number(f['bytes']),
      audio_channels: number(f['channels']) || null
    }];
  });
  if (formats.length === 0) return null;
  return { title: String(answer['title'] ?? '').slice(0, 300), duration: number(answer['seconds']), thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, formats };
}
