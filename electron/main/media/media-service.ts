import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { app, dialog, session as sessions, type BaseWindow, type Session, type WebContents } from 'electron';
import type { MediaItem, MediaList, MediaOption } from '../../../shared/media';
import type { DownloadRecord } from '../../database';
import type { ProfileContext } from '../data-port';
import { isWebUrl } from '../navigation-manager';
import { MEDIA_EXTENSION } from './classify';
import { isPlainFile, MediaDetector, type PageFindings } from './detector';
import { allProtected, explain, isLive, MP3_RATES, planOptions, safeFileName, toItem, type Recipe, type ToolInfo } from './formats';
import { previewYouTube } from './youtube';
import { decodeRequest, MediaDownload, workFolder, type MediaRequest } from './media-download';
import { MediaTools, stopProcess } from './tools';

const ANALYZE_TIMEOUT_MS = 90_000;
const MAX_ENTRIES = 3;
const MAX_MANIFESTS = 3;
const MAX_DIRECT = 8;
/** Nhỏ hơn mức này là tiếng báo hoặc hình động trang trí. */
const MIN_BYTES = 50_000;
const ASK_TIMEOUT_MS = 5000;
const PROTECTED = 'Video này có khóa bản quyền nên không tải được.';
const AUDIO = /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i;
const MAX_JSON = 60_000_000;
/** Ảnh xem trước lớn hơn mức này thì bỏ. */
const MAX_IMAGE = 500_000;
const KEEP_MS = 10 * 60 * 1000;
const STALE_MS = 7 * 24 * 60 * 60 * 1000;

/** Điều sẽ làm khi người dùng chọn một dòng. */
type Plan =
  | { kind: 'direct'; url: string; referrer: string; fileName: string }
  | { kind: 'tool'; request: MediaRequest; fileName: string };

interface Page {
  url: string;
  plans: Map<string, Plan>;
  /** Danh sách đầy đủ gần nhất, để mở lại bảng là thấy ngay. */
  full: { list: MediaList; at: number } | null;
}

interface Context {
  contents: WebContents;
  profile: ProfileContext;
  window: BaseWindow;
}

export interface MediaEvents {
  onToolsChanged(): void;
  onFailed(profile: ProfileContext, message: string): void;
}

/** Nối việc nhận ra video, bộ công cụ và trình quản lý tải xuống. */
export class MediaService {
  readonly detector = new MediaDetector();
  readonly tools: MediaTools;
  private readonly work = join(app.getPath('userData'), 'media-temp');
  private pages = new WeakMap<WebContents, Page>();
  private running = new Set<string>();

  constructor(private events: MediaEvents) {
    this.tools = new MediaTools(join(app.getPath('userData'), 'media-tools'), () => events.onToolsChanged());
    this.removeStale();
  }

  /** Những gì tải thẳng được, có ngay không cần chờ. */
  async list({ contents, profile }: Context): Promise<MediaList> {
    const kept = this.pages.get(contents);
    if (kept?.full && kept.url === contents.getURL() && Date.now() - kept.full.at < KEEP_MS) return kept.full.list;
    const page = this.reset(contents);
    const web = sessions.fromPartition(profile.partition);
    const preview = await previewYouTube(contents, page.url);
    if (preview) return { items: await this.fromTool(page, page.url, '', contents.getTitle(), preview, web), complete: false, problem: null };
    const findings = await this.detector.probe(contents);
    const items = await this.direct(contents, page, findings, web);
    return { items, complete: false, problem: items.length === 0 && findings.media.some((m) => m.isProtected) ? PROTECTED : null };
  }

  /** Hỏi yt-dlp về trang, và về các danh sách phát mà trang đã nạp. */
  async analyze(context: Context): Promise<MediaList> {
    const { contents, profile } = context;
    if (!this.tools.ready) return this.list(context);
    await this.tools.refresh();
    const current = this.pages.get(contents);
    // Giữ các lựa chọn đang hiện: người dùng có thể bấm trong lúc chờ.
    const page = current?.url === contents.getURL() ? current : this.reset(contents);
    const web = sessions.fromPartition(profile.partition);
    const title = contents.getTitle();
    const findings = await this.detector.probe(contents);
    const manifests = findings.manifests.slice(-MAX_MANIFESTS);
    const [main, ...streams] = await Promise.all([
      isWebUrl(page.url) ? this.inspect(page.url, '', web) : { info: null, error: 'Unsupported URL' },
      ...manifests.map((m) => this.inspect(m.url, m.referrer || page.url, web))
    ]);
    const fromPage = async (): Promise<MediaItem[]> => (main.info ? this.fromTool(page, page.url, '', title, main.info, web) : []);
    // yt-dlp biết riêng trang này thì danh sách của nó là đầy đủ nhất.
    let items = main.info && !/^(Generic|HTML5MediaEmbed)$/.test(main.info.extractor_key ?? '') ? await fromPage() : [];
    if (items.length > 0) {
      const list: MediaList = { items, complete: true, problem: null };
      page.full = { list, at: Date.now() };
      return list;
    }
    items = await this.direct(contents, page, findings, web);
    for (const [i, { info }] of streams.entries()) {
      const { url, referrer } = manifests[i]!;
      if (info) items.push(...await this.fromTool(page, url, referrer || page.url, title, { ...info, thumbnail: info.thumbnail || findings.image }, web, true));
    }
    if (items.length === 0) items = await fromPage();
    if (items.length > 0) return { items, complete: true, problem: null };

    const infos = [main, ...streams].flatMap((r) => (r.info ? entriesOf(r.info) : []));
    const problem = findings.media.some((m) => m.isProtected) || infos.some(allProtected) ? PROTECTED
      : infos.some(isLive) ? 'Video đang phát trực tiếp. Hãy tải sau khi buổi phát kết thúc.'
        : explain(main.error || 'no formats');
    return { items, complete: true, problem };
  }

  async download({ contents, profile, window }: Context, optionId: string): Promise<void> {
    let plan = this.pages.get(contents)?.plans.get(optionId);
    if (!plan) throw new Error('Danh sách đã cũ. Hãy mở lại bảng tải video.');
    if (plan.kind === 'direct') {
      // Chromium luôn bỏ Referer khi tải file, nên máy chủ đòi đúng nơi nhúng phải tải bằng yt-dlp.
      if (await ask(sessions.fromPartition(profile.partition), plan.url, '')) return profile.downloads.downloadAs(plan.url, plan.fileName);
      plan = { kind: 'tool', fileName: plan.fileName, request: { url: plan.url, format: 'b', mp3: null, entry: 1, referrer: plan.referrer, bytes: 0 } };
    }
    if (!this.tools.ready) {
      await this.tools.install();
      if (!this.tools.ready) throw new Error(this.tools.state.error ?? 'Chưa cài được bộ tải video. Hãy thử lại.');
    }
    let path = profile.downloads.destination(plan.fileName);
    if (profile.store.settings.get('downloads.askBeforeSave')) {
      const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: path });
      if (canceled || !filePath) return;
      path = extname(filePath) ? filePath : filePath + extname(path);
      // Người dùng đã đồng ý thay file cũ trong hộp thoại.
      rmSync(path, { force: true });
    }
    await this.start(profile, plan.request, path);
  }

  /** Tải tiếp mục còn dở từ lần chạy trước, hoặc tải lại mục đã hủy. */
  restart(profile: ProfileContext, record: DownloadRecord): void {
    const request = decodeRequest(record);
    if (!request || !this.tools.ready) throw new Error('Hãy mở lại trang có video rồi tải lại.');
    const path = record.savePath && existsSync(dirname(record.savePath)) && !existsSync(record.savePath)
      ? record.savePath : profile.downloads.destination(record.fileName);
    void this.start(profile, request, path).catch((error: Error) => this.events.onFailed(profile, error.message));
  }

  /** Bỏ phần tải dở của một mục không còn cần. */
  discard(record: DownloadRecord): void {
    const request = decodeRequest(record);
    if (!request) return;
    const folder = workFolder(this.work, request);
    if (!this.running.has(folder)) rmSync(folder, { recursive: true, force: true });
  }

  private async start(profile: ProfileContext, request: MediaRequest, path: string): Promise<void> {
    const folder = workFolder(this.work, request);
    if (this.running.has(folder)) throw new Error('Mục này đang được tải rồi.');
    this.running.add(folder);
    const web = sessions.fromPartition(profile.partition);
    const item = new MediaDownload(this.tools, folder, request, path, {
      proxy: await proxyFor(web, request.url),
      userAgent: web.getUserAgent(),
      onFailed: (message) => this.events.onFailed(profile, `${basename(path)}: ${message}`),
      onSettled: (state) => {
        this.running.delete(folder);
        // Cửa sổ riêng tư không để lại phần tải dở trên máy.
        if (profile.isPrivate && state === 'interrupted') rmSync(folder, { recursive: true, force: true });
      }
    });
    profile.downloads.adopt(item);
    item.start();
  }

  private reset(contents: WebContents): Page {
    const page: Page = { url: contents.getURL(), plans: new Map(), full: null };
    this.pages.set(contents, page);
    return page;
  }

  private option(page: Page, plan: Plan, option: Omit<MediaOption, 'id'>): MediaOption {
    const id = randomUUID();
    page.plans.set(id, plan);
    return { id, ...option };
  }

  /** Mỗi thẻ video một mục; file trang đã nạp mà không thuộc thẻ nào thì thành mục riêng. */
  private async direct(contents: WebContents, page: Page, { media, files, image }: PageFindings, web: Session): Promise<MediaItem[]> {
    const loaded = new Set(files.map((f) => f.url));
    const used = new Set<string>();
    const claim = (url: string): boolean => !used.has(url) && Boolean(used.add(url));
    const groups = media
      .map((m) => ({ ...m, sources: m.sources.filter((s) => (loaded.has(s.url) || isPlainFile(s.url) || m.seconds > 0) && claim(s.url)) }))
      .filter((m) => m.sources.length > 0 && !m.isProtected);
    for (const { url, referrer } of files) {
      if (claim(url)) groups.push({ sources: [{ url, label: '' }], referrer, height: 0, seconds: 0, isAudio: AUDIO.test(new URL(url).pathname), isProtected: false });
    }
    const title = contents.isDestroyed() ? '' : contents.getTitle();
    const facts = new Map(await Promise.all(groups.slice(0, MAX_DIRECT).flatMap((g) => g.sources.map(async (s) => [s.url, await ask(web, s.url, g.referrer)] as const))));
    // Một ảnh của trang không nói được gì khi trang có nhiều video.
    const picture = groups.length === 1 ? await pictureOf(web, image) : null;
    return groups.slice(0, MAX_DIRECT).flatMap((g): MediaItem[] => {
      const sources = g.sources.flatMap((s) => { const fact = facts.get(s.url); return fact ? [{ ...s, ...fact, ext: extensionOf(s.url, fact.type, g.isAudio) }] : []; });
      const first = sources[0];
      if (!first || (first.bytes > 0 && first.bytes < MIN_BYTES)) return [];
      // Mở thẳng một file thì Chromium lấy địa chỉ làm tên trang.
      const named = title && !first.url.includes(title) ? title : '';
      const name = groups.length === 1 && named ? named : nameOf(first.url) || title;
      const options = sources.map((s, i) => {
        const label = resolutionOf(s.label) || (i === 0 && g.height ? `${g.height}p` : g.isAudio ? 'File gốc' : 'Chất lượng gốc');
        return this.option(page, { kind: 'direct', url: s.url, referrer: g.referrer, fileName: safeFileName(name, sources.length > 1 ? label : '', s.ext) },
          { kind: g.isAudio ? 'audio' : 'video', label, detail: s.ext.toUpperCase(), bytes: s.bytes, approximate: false });
      });
      if (this.tools.ready && first.ext !== 'mp3') {
        for (const rate of MP3_RATES) {
          options.push(this.option(page, {
            kind: 'tool', fileName: safeFileName(name, '', 'mp3'),
            request: { url: first.url, format: 'ba/b', mp3: rate, entry: 1, referrer: g.referrer, bytes: first.bytes }
          }, { kind: 'audio', label: `MP3 ${rate} kbps`, detail: 'MP3', bytes: Math.round((rate * 1000 * g.seconds) / 8), approximate: true }));
        }
      }
      return [{ id: randomUUID(), title: name, seconds: g.seconds ? Math.round(g.seconds) : null, image: picture, options }];
    });
  }

  private async fromTool(page: Page, url: string, referrer: string, title: string, info: ToolInfo, web: Session, isStream = false): Promise<MediaItem[]> {
    return (await Promise.all((info.entries ?? [info]).map(async (entry, index): Promise<MediaItem[]> => {
      if (!entry || isLive(entry)) return [];
      // Tên của một luồng chỉ là tên file kiểu "master"; tên trang có ích hơn.
      const named = isStream ? { ...entry, title } : entry;
      const name = named.title || title;
      const options = planOptions(entry).map(({ option, recipe }) => this.option(page, this.plan(url, referrer, index + 1, name, option.label, recipe), option));
      return options.length ? [toItem(randomUUID(), title, named, await pictureOf(web, entry.thumbnail ?? ''), options)] : [];
    }))).flat();
  }

  private plan(url: string, referrer: string, entry: number, title: string, label: string, recipe: Recipe): Plan {
    return {
      kind: 'tool', fileName: safeFileName(title, recipe.mp3 || !/^\d/.test(label) ? '' : label, recipe.ext),
      request: { url, referrer, entry, format: recipe.format, mp3: recipe.mp3, bytes: recipe.bytes }
    };
  }

  private async inspect(url: string, referrer: string, web: Session): Promise<{ info: ToolInfo | null; error: string }> {
    const proxy = await proxyFor(web, url);
    return new Promise((resolve) => {
      const child = this.tools.spawn([
        '-J', '--no-playlist', '--playlist-items', `1:${MAX_ENTRIES}`, '--proxy', proxy,
        ...(referrer ? ['--referer', referrer, '--user-agent', web.getUserAgent()] : []), '--', url
      ]);
      const chunks: Buffer[] = [];
      let size = 0;
      let error = '';
      const timer = setTimeout(() => { error += ' timed out'; stopProcess(child); }, ANALYZE_TIMEOUT_MS);
      child.stdout!.on('data', (data: Buffer) => {
        if ((size += data.length) > MAX_JSON) stopProcess(child);
        else chunks.push(data);
      });
      child.stderr!.setEncoding('utf8').on('data', (text: string) => (error = (error + text).slice(-8000)));
      const finish = (): void => {
        clearTimeout(timer);
        let info: ToolInfo | null = null;
        try {
          info = JSON.parse(Buffer.concat(chunks).toString('utf8')) as ToolInfo | null;
        } catch { /* Không tìm thấy video: lý do nằm trong stderr. */ }
        resolve({ info, error });
      };
      child.once('error', (reason) => { error += String(reason); finish(); });
      child.once('close', finish);
    });
  }

  private removeStale(): void {
    try {
      for (const name of readdirSync(this.work)) {
        const path = join(this.work, name);
        if (Date.now() - statSync(path).mtimeMs > STALE_MS) rmSync(path, { recursive: true, force: true });
      }
    } catch { /* Chưa tải video nào. */ }
  }
}

const entriesOf = (info: ToolInfo): ToolInfo[] => (info.entries ? info.entries.filter((e): e is ToolInfo => e !== null) : [info]);

/** yt-dlp không biết cài đặt mạng của hệ thống mà Chromium đang dùng. Chuỗi rỗng là nối thẳng. */
async function proxyFor(web: Session, url: string): Promise<string> {
  const [, kind, address] = /^(PROXY|HTTPS|SOCKS5?|SOCKS4)\s+([\w.:[\]-]+)/.exec(await web.resolveProxy(url)) ?? [];
  if (!kind || !address) return '';
  return `${kind === 'PROXY' ? 'http' : kind === 'HTTPS' ? 'https' : kind === 'SOCKS5' ? 'socks5' : 'socks4'}://${address}`;
}

/** Hỏi máy chủ dung lượng và kiểu file bằng cách xin đúng một byte. null khi địa chỉ không tải được. */
async function ask(web: Session, url: string, referrer: string): Promise<{ bytes: number; type: string } | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ASK_TIMEOUT_MS);
  try {
    const response = await web.fetch(url, { headers: { Range: 'bytes=0-0', ...(referrer ? { Referer: referrer } : {}) }, credentials: 'include', signal: abort.signal });
    const type = response.headers.get('content-type')?.split(';')[0]!.trim().toLowerCase() ?? '';
    const range = /\/(\d+)\s*$/.exec(response.headers.get('content-range') ?? '')?.[1];
    const bytes = Number(range ?? (response.status === 200 ? response.headers.get('content-length') : 0)) || 0;
    void response.body?.cancel().catch(() => undefined);
    return response.ok && !/^(text|image)\//.test(type) ? { bytes, type } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Ảnh xem trước nhỏ, nhúng thẳng vào danh sách vì giao diện không được tải gì từ mạng. */
async function pictureOf(web: Session, url: string): Promise<string | null> {
  if (!isWebUrl(url)) return null;
  try {
    const response = await web.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
    const type = response.headers.get('content-type')?.split(';')[0]!.trim().toLowerCase() ?? '';
    if (!response.ok || !response.body || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > MAX_IMAGE) return void reader.cancel().catch(() => undefined), null;
      chunks.push(value);
    }
    return `data:${type};base64,${Buffer.concat(chunks).toString('base64')}`;
  } catch {
    return null;
  }
}

function extensionOf(url: string, type: string, isAudio: boolean): string {
  const fromPath = MEDIA_EXTENSION.exec(new URL(url).pathname)?.[1]?.toLowerCase();
  if (fromPath) return fromPath;
  const known: Record<string, string> = {
    'video/webm': 'webm', 'video/quicktime': 'mov', 'video/ogg': 'ogv', 'video/x-matroska': 'mkv',
    'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/wav': 'wav', 'audio/flac': 'flac'
  };
  return known[type] ?? (isAudio ? 'm4a' : 'mp4');
}

function nameOf(url: string): string {
  try {
    return basename(decodeURIComponent(new URL(url).pathname)).replace(MEDIA_EXTENSION, '');
  } catch {
    return '';
  }
}

/** Trang ghi "720", "720p" hoặc "HD 1080" cho từng nguồn. */
function resolutionOf(label: string): string {
  const lines = /(?:^|\D)(\d{3,4})\s*p?(?:\D|$)/i.exec(label)?.[1];
  return lines ? `${lines}p` : '';
}
