import { webFrameMain, type WebContents, type WebFrameMain } from 'electron';
import { classify, MEDIA_EXTENSION, videoPage } from './classify';

export interface FoundFile {
  url: string;
  /** Địa chỉ trang hoặc khung nhúng đã nạp file; nhiều máy chủ video đòi đúng nơi này. */
  referrer: string;
}

/** Một thẻ video hoặc audio mà trang đang có. */
export interface PageMedia {
  sources: { url: string; label: string }[];
  referrer: string;
  height: number;
  /** 0 khi chưa biết hoặc là buổi phát trực tiếp. */
  seconds: number;
  isAudio: boolean;
  isProtected: boolean;
}

export interface PageFindings {
  media: PageMedia[];
  files: FoundFile[];
  manifests: FoundFile[];
  /** Ảnh đại diện của video hoặc của trang; rỗng khi không có. */
  image: string;
}

interface Watched {
  url: string;
  found: boolean;
}

const MAX_FRAMES = 20;
const MAX_FOUND = 40;
/** Ngắn hơn mức này thường là tiếng báo hoặc hiệu ứng. */
const MIN_SECONDS = 3;
const PROBE_TIMEOUT_MS = 1500;

const PROBE = `(() => ({
  image: (() => { const v = document.querySelector('video[poster]'); const m = document.querySelector('meta[property="og:image"]');
    try { return v && v.poster || (m && m.content ? new URL(m.content, document.baseURI).href : ''); } catch { return ''; } })(),
  media: Array.from(document.querySelectorAll('video,audio')).slice(0, 20).map((m) => ({
    sources: [{ url: m.currentSrc || m.src || '', label: '' }].concat(Array.from(m.querySelectorAll('source')).slice(0, 12).map((s) => ({
      url: s.src, label: s.getAttribute('size') || s.getAttribute('res') || s.getAttribute('label') || '' }))),
    height: m.videoWidth && m.videoHeight ? Math.min(m.videoWidth, m.videoHeight) : 0,
    seconds: Number.isFinite(m.duration) ? m.duration : 0, isLive: m.duration === Infinity,
    isAudio: m.tagName === 'AUDIO', isProtected: !!m.mediaKeys })),
  resources: performance.getEntriesByType('resource')
    .filter((r) => /^(video|audio)$/.test(r.initiatorType) || /\\.(m3u8|mpd)([?#]|$)/i.test(r.name) || /mpegurl|dash\\+xml/i.test(r.contentType || ''))
    .slice(-40).map((r) => ({ url: r.name, initiator: r.initiatorType, contentType: r.contentType || '' }))
}))()`;

/**
 * Biết trang của từng tab có video hay không bằng cách hỏi chính trang đó.
 * Không dùng session.webRequest: chỉ cần một bộ nghe ở đó là các tiện ích chặn quảng cáo ngừng hoạt động.
 */
export class MediaDetector {
  private pages = new Map<number, Watched>();

  watch(contents: WebContents, onChange: () => void): void {
    const { id } = contents;
    const reset = (url: string): void => {
      this.pages.set(id, { url, found: false });
      onChange();
    };
    const check = (): void => {
      const page = this.pages.get(id);
      if (!page || page.found || videoPage(page.url) !== null) return;
      void this.probe(contents).then(({ media, files, manifests }) => {
        // Trang có thể đã chuyển đi trong lúc hỏi.
        if (this.pages.get(id) !== page || page.found) return;
        const playable = media.some((m) => m.seconds >= MIN_SECONDS || (!m.isAudio && m.sources.length > 0));
        if (!playable && manifests.length === 0 && !files.some((f) => !/\.(mp3|ogg|wav|m4a|aac)$/i.test(new URL(f.url).pathname))) return;
        page.found = true;
        onChange();
      });
    };
    this.pages.set(id, { url: contents.getURL(), found: false });
    contents.on('did-navigate', (_e, url) => reset(url));
    contents.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      const page = this.pages.get(id);
      if (!isMainFrame || !page || url.split('#')[0] === page.url.split('#')[0]) return;
      reset(url);
    });
    // Mặc định trình duyệt chỉ nhớ 250 tài nguyên đầu; trang báo thường vượt mức đó trước khi tới video.
    contents.on('did-frame-navigate', (_e, _url, _code, _status, _main, processId, routingId) => {
      webFrameMain.fromId(processId, routingId)?.executeJavaScript('performance.setResourceTimingBufferSize(2000)').catch(() => undefined);
    });
    contents.on('did-stop-loading', check);
    contents.on('media-started-playing', check);
    contents.once('destroyed', () => this.pages.delete(id));
  }

  found(contents: WebContents): boolean {
    const page = this.pages.get(contents.id);
    return page ? videoPage(page.url) ?? page.found : false;
  }

  /** Hỏi trang và các khung nhúng về thẻ video, các nguồn và các danh sách phát đã nạp. */
  async probe(contents: WebContents): Promise<PageFindings> {
    const frames = contents.isDestroyed() ? [] : contents.mainFrame.framesInSubtree.slice(0, MAX_FRAMES);
    const answers = await Promise.all(frames.map(probeFrame));
    const unique = (list: FoundFile[]): FoundFile[] => [...new Map(list.map((f) => [f.url, f])).values()].slice(-MAX_FOUND);
    return {
      media: answers.flatMap((a) => a.media),
      files: unique(answers.flatMap((a) => a.files)),
      manifests: unique(answers.flatMap((a) => a.manifests)),
      image: answers.find((a) => a.image)?.image ?? ''
    };
  }
}

const asList = (value: unknown, limit: number): Record<string, unknown>[] =>
  (Array.isArray(value) ? value.slice(0, limit) : []).filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null);
const asText = (value: unknown, limit: number): string => (typeof value === 'string' ? value.slice(0, limit) : '');
const isWeb = (url: string): boolean => url.length < 20_000 && /^https?:/i.test(url) && URL.canParse(url);

/** Câu trả lời do website kiểm soát, nên chỉ nhận đúng kiểu và có giới hạn. */
async function probeFrame(frame: WebFrameMain): Promise<PageFindings> {
  const referrer = isWeb(frame.url) ? frame.url : '';
  const timeout = new Promise<null>((done) => setTimeout(done, PROBE_TIMEOUT_MS, null));
  const raw: unknown = await Promise.race([frame.executeJavaScript(PROBE).catch(() => null), timeout]);
  const answer = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const result: PageFindings = { media: [], files: [], manifests: [], image: '' };
  const image = asText(answer['image'], 20_000);
  if (isWeb(image)) result.image = image;
  for (const m of asList(answer['media'], 20)) {
    const sources = asList(m['sources'], 13).map((s) => ({ url: asText(s['url'], 20_000), label: asText(s['label'], 30) })).filter((s) => isWeb(s.url));
    const seconds = typeof m['seconds'] === 'number' && m['seconds'] > 0 && m['seconds'] < 1e7 ? m['seconds'] : 0;
    const height = Number.isInteger(m['height']) ? (m['height'] as number) : 0;
    for (const { url } of sources) if (classify({ url, initiator: '', contentType: '' }) === 'manifest') result.manifests.push({ url, referrer });
    // Luồng ghép (blob:) không có địa chỉ, nhưng độ dài của nó vẫn cho biết trang có video.
    if (m['isLive'] !== true || sources.length) {
      result.media.push({ sources: sources.filter((s) => classify({ url: s.url, initiator: '', contentType: '' }) !== 'manifest'), referrer, height, seconds, isAudio: m['isAudio'] === true, isProtected: m['isProtected'] === true });
    } else result.media.push({ sources: [], referrer, height, seconds: MIN_SECONDS, isAudio: m['isAudio'] === true, isProtected: m['isProtected'] === true });
  }
  for (const r of asList(answer['resources'], MAX_FOUND)) {
    const url = asText(r['url'], 20_000);
    const signal = classify({ url, initiator: asText(r['initiator'], 30), contentType: asText(r['contentType'], 200) });
    if (signal) result[signal === 'file' ? 'files' : 'manifests'].push({ url, referrer });
  }
  return result;
}

export const isPlainFile = (url: string): boolean => MEDIA_EXTENSION.test(new URL(url).pathname);
