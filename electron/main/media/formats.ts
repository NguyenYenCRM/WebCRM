import type { MediaItem, MediaOption } from '../../../shared/media';

/** Phần dữ liệu `yt-dlp -J` mà WebCRM dùng. Mọi trường đều có thể thiếu. */
export interface ToolFormat {
  format_id?: string;
  ext?: string;
  protocol?: string;
  vcodec?: string | null;
  acodec?: string | null;
  width?: number | null;
  height?: number | null;
  tbr?: number | null;
  abr?: number | null;
  audio_channels?: number | null;
  filesize?: number | null;
  filesize_approx?: number | null;
  language_preference?: number | null;
  has_drm?: boolean | string | null;
}

export interface ToolInfo {
  _type?: string;
  extractor_key?: string;
  title?: string;
  thumbnail?: string | null;
  duration?: number | null;
  is_live?: boolean | null;
  live_status?: string | null;
  formats?: ToolFormat[];
  entries?: (ToolInfo | null)[];
}

/** Cách tải một lựa chọn; giữ trong tiến trình main, giao diện chỉ biết mã. */
export interface Recipe {
  /** Biểu thức -f của yt-dlp. */
  format: string;
  /** Bitrate MP3, hoặc null khi giữ nguyên video. */
  mp3: number | null;
  /** Đuôi file dự kiến. */
  ext: string;
  bytes: number;
}

export interface PlannedOption {
  option: Omit<MediaOption, 'id'>;
  recipe: Recipe;
}

export const MP3_RATES = [192, 128] as const;

const none = (codec: string | null | undefined): boolean => codec === 'none';
const isMp4Audio = (f: ToolFormat): boolean => /^(mp4a|aac)/.test(f.acodec ?? '') || (!f.acodec && f.ext === 'm4a');
/** Dolby và âm thanh vòm không mở được ở mọi máy; bản DRC đã bị nén độ to nhỏ. */
const isPlainAudio = (f: ToolFormat): boolean => !/^(ac-|ec-|dts)/.test(f.acodec ?? '') && (f.audio_channels ?? 2) <= 2 && !/drc/i.test(f.format_id ?? '');

/** H.264 mở được ở mọi máy; HEVC cần tiện ích trả tiền trên Windows nên xếp cuối. */
function codecRank(f: ToolFormat): number {
  const codec = f.vcodec ?? '';
  if (/^(avc|h264)/.test(codec)) return 4;
  if (codec === '') return 3;
  if (/^av01/.test(codec)) return 2;
  return /^(hev|hvc|dvh)/.test(codec) ? 0 : 1;
}

function sizeOf(f: ToolFormat, seconds: number): { bytes: number; exact: boolean } {
  if (f.filesize) return { bytes: f.filesize, exact: true };
  return { bytes: Math.round(f.filesize_approx ?? ((f.tbr ?? 0) * 1000 * seconds) / 8), exact: false };
}

function bestAudio(audios: ToolFormat[], mp4: boolean): ToolFormat | undefined {
  // Tiếng gốc của video trước, rồi tới loại ghép được mà không phải đổi định dạng, rồi tới chất lượng.
  const score = (f: ToolFormat): number[] => [f.language_preference ?? 0, isPlainAudio(f) ? 1 : 0, isMp4Audio(f) === mp4 ? 1 : 0, f.abr ?? f.tbr ?? 0];
  return [...audios].sort((a, b) => {
    const [x, y] = [score(a), score(b)];
    return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]! || y[3]! - x[3]!;
  })[0];
}

/** Khi tiếng chỉ có kèm hình: lấy bản nhẹ nhất từ 360p trở lên, để không tải cả bản Full HD chỉ vì phần tiếng. */
function lightest(videos: ToolFormat[]): ToolFormat | undefined {
  const byWeight = [...videos].sort((a, b) => (a.height ?? 0) - (b.height ?? 0) || (a.tbr ?? 0) - (b.tbr ?? 0));
  return byWeight.find((f) => (f.height ?? 0) >= 360) ?? byWeight.at(-1);
}

/** Gộp hàng chục định dạng của trang thành mỗi độ phân giải một dòng, kèm các mức MP3. */
export function planOptions(info: ToolInfo): PlannedOption[] {
  const seconds = info.duration ?? 0;
  const usable = (info.formats ?? []).filter((f) => f.format_id && !f.has_drm && f.ext !== 'mhtml' && !(none(f.vcodec) && none(f.acodec)));
  const videos = usable.filter((f) => !none(f.vcodec) && !(f.vcodec == null && !f.height && f.acodec && !none(f.acodec)));
  const audios = usable.filter((f) => none(f.vcodec));

  const byLabel = new Map<string, ToolFormat>();
  for (const f of videos) {
    // Video dọc 1080x1920 vẫn được gọi là 1080p.
    const lines = f.width && f.height ? Math.min(f.width, f.height) : f.height ?? 0;
    const label = lines ? `${lines}p` : 'Chất lượng gốc';
    const current = byLabel.get(label);
    if (!current || codecRank(f) - codecRank(current) > 0 || (codecRank(f) === codecRank(current) && (f.tbr ?? 0) > (current.tbr ?? 0))) byLabel.set(label, f);
  }
  if (byLabel.size > 1) byLabel.delete('Chất lượng gốc');

  const planned = [...byLabel].sort(([a], [b]) => parseInt(b) - parseInt(a)).map(([label, video]): PlannedOption => {
    const mp4 = codecRank(video) !== 1;
    const audio = none(video.acodec) ? bestAudio(audios, mp4) : undefined;
    const ext = !audio ? (/m3u8|dash/.test(video.protocol ?? '') ? 'mp4' : video.ext ?? 'mp4') : mp4 && isMp4Audio(audio) ? 'mp4' : !mp4 && audio.ext === 'webm' ? 'webm' : 'mkv';
    const sizes = [video, ...(audio ? [audio] : [])].map((f) => sizeOf(f, seconds));
    const bytes = sizes.every((s) => s.bytes > 0) ? sizes.reduce((sum, s) => sum + s.bytes, 0) : 0;
    const limit = video.height ? `[height<=${video.height}]` : '';
    return {
      option: { kind: 'video', label, detail: ext.toUpperCase(), bytes, approximate: !sizes.every((s) => s.exact) },
      // Phần sau dấu / dùng khi trang đổi mã định dạng giữa lúc xem danh sách và lúc tải.
      recipe: { format: `${video.format_id}${audio ? `+${audio.format_id}` : ''}/bv*${limit}+ba/b${limit}`, mp3: null, ext, bytes }
    };
  });

  // acodec thiếu nghĩa là chưa biết, vẫn cho thử.
  const sound = audios.length ? bestAudio(audios, true) : lightest(videos.filter((f) => !none(f.acodec)));
  if (sound && audios.includes(sound) && isMp4Audio(sound)) {
    const { bytes, exact } = sizeOf(sound, seconds);
    planned.push({ option: { kind: 'audio', label: 'Bản gốc', detail: 'M4A', bytes, approximate: !exact }, recipe: { format: `${sound.format_id}/ba[ext=m4a]/ba`, mp3: null, ext: 'm4a', bytes } });
  }
  if (sound) {
    for (const rate of MP3_RATES) {
      const bytes = Math.round((rate * 1000 * seconds) / 8);
      const format = `${sound.format_id}/ba/b`;
      planned.push({ option: { kind: 'audio', label: `MP3 ${rate} kbps`, detail: 'MP3', bytes, approximate: true }, recipe: { format, mp3: rate, ext: 'mp3', bytes: sizeOf(sound, seconds).bytes } });
    }
  }
  return planned;
}

export const isLive = (info: ToolInfo): boolean => info.is_live === true || info.live_status === 'is_live' || info.live_status === 'is_upcoming';
export const allProtected = (info: ToolInfo): boolean => Boolean(info.formats?.length) && info.formats!.every((f) => Boolean(f.has_drm));

export function toItem(id: string, title: string, info: ToolInfo, image: string | null, options: MediaItem['options']): MediaItem {
  return { id, title: info.title || title, seconds: info.duration ? Math.round(info.duration) : null, image, options };
}

/** Tên file an toàn trên Windows, macOS và Linux. */
export function safeFileName(title: string, suffix: string, ext: string): string {
  let name = title.normalize('NFC').replace(/[<>:"/\\|?*\p{C}]/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
  // Hệ thống file giới hạn 255 byte; chữ Việt có dấu tốn tới 3 byte.
  while (Buffer.byteLength(name) > 180) name = [...name].slice(0, -1).join('');
  name = name.trim() || 'video';
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) name = `_${name}`;
  return `${name}${suffix ? ` (${suffix})` : ''}.${ext.replace(/[^a-z0-9]/gi, '') || 'mp4'}`;
}

/** Đổi thông báo kỹ thuật của yt-dlp thành câu cho người dùng. */
export function explain(stderr: string): string {
  if (/DRM/.test(stderr)) return 'Video này có khóa bản quyền nên không tải được.';
  if (/No space left|not enough space|ENOSPC/i.test(stderr)) return 'Ổ đĩa đã đầy.';
  if (/not a bot/i.test(stderr)) return 'Trang đang đòi xác minh người dùng nên chưa cho tải. Hãy thử lại sau.';
  if (/not available (in|from) your (country|location)|geo.?restrict/i.test(stderr)) return 'Video này bị giới hạn theo quốc gia.';
  if (/live event will begin|premieres in|is upcoming/i.test(stderr)) return 'Video này chưa phát. Hãy tải sau khi phát xong.';
  if (/log ?in|sign in|cookies|private video|members?.only|subscri|premium|purchase|payment|password/i.test(stderr)) {
    return 'Video này chỉ dành cho người đã đăng nhập hoặc trả phí, WebCRM không tải được.';
  }
  if (/Unsupported URL|No video|no formats|There('s| is) no/i.test(stderr)) return 'Không tìm thấy video tải được trên trang này.';
  if (/HTTP Error 4\d\d/.test(stderr)) return 'Trang không cho tải video này.';
  if (/timed? ?out|urlopen|getaddrinfo|Unable to download|Connection|network/i.test(stderr)) return 'Không kết nối được tới trang có video. Hãy kiểm tra mạng rồi thử lại.';
  return 'Không tải được video này.';
}
