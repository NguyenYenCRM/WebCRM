import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { WebContentsView, type Session, type WebContents } from 'electron';
import { IDENTIFY_HOST, withOwnName } from '../../../shared/identity';
import { passkeysWork } from '../../../shared/passkeys';
import { belongsTo, parseSites, siteOf } from '../../../shared/safety';
import type { Preferences } from '../../../shared/settings';
import { extensionsOf, MODERN } from '../extensions/host';
import type { AdLists } from './ad-lists';
import { ALLOW_FROM, YOUTUBE, youtubeScript } from './extension-files';
import type { ResourceType } from './filters';

/** Chặn quảng cáo trên session của một hồ sơ hoặc của một phiên riêng tư. */
export interface AdBlocker {
  /** Xong khi lần áp dụng đầu tiên đã có hiệu lực. */
  readonly ready: Promise<void>;
  readonly problem: string | null;
  apply(prefs: Preferences): Promise<void>;
  /** Số yêu cầu đã chặn từ lúc `since`; null khi không đếm được. */
  count(contents: WebContents, since: number): Promise<number | null>;
  /** Đặt lại từ đầu, sau khi dữ liệu website của hồ sơ bị xóa. */
  reapply(prefs: Preferences): Promise<void>;
  dispose(): void;
}

interface Wanted {
  on: boolean;
  /** Các website mà người dùng đã tắt chặn. */
  allowed: string[];
  doNotTrack: boolean;
}
const wantedFrom = (prefs: Preferences): Wanted => ({
  on: prefs['ads.block'], allowed: prefs['ads.block'] ? parseSites(prefs['ads.allowed']) : [], doNotTrack: prefs['privacy.doNotTrack']
});
const isIp = (site: string): boolean => /^[\d.]+$/.test(site);
const pages = (sites: readonly string[]): string[] => sites.map((s) => (isIp(s) ? `*://${s}/*` : `*://*.${s}/*`));

/** Chạy trong trang của tiện ích kèm sẵn. Chromium nhớ các lựa chọn này nên mỗi lần đều đặt lại từ đầu. */
const CONFIGURE = `(async ({ rulesets, sites, scripts, userAgent }) => {
  const dnr = chrome.declarativeNetRequest;
  const now = await dnr.getEnabledRulesets();
  await dnr.updateEnabledRulesets({ enableRulesetIds: rulesets.filter((r) => !now.includes(r)), disableRulesetIds: now.filter((r) => !rulesets.includes(r)) });
  const allow = (id, condition) => ({ id, priority: 10, action: { type: 'allow' }, condition });
  await dnr.updateDynamicRules({ removeRuleIds: [${ALLOW_FROM}, ${ALLOW_FROM + 1}], addRules: sites.length ? [allow(${ALLOW_FROM}, { initiatorDomains: sites })] : [] });
  // Nhờ điều kiện theo trang ngoài cùng, khung nhúng trong trang được miễn cũng được miễn. Electron 32 chưa biết điều kiện này.
  if (sites.length) try {
    await dnr.updateDynamicRules({ addRules: [allow(${ALLOW_FROM + 1}, { topDomains: sites })] });
  } catch {}
  await dnr.updateDynamicRules({ removeRuleIds: [${ALLOW_FROM + 2}], addRules: [{
    id: ${ALLOW_FROM + 2}, priority: 100, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'user-agent', operation: 'set', value: userAgent }] },
    condition: { requestDomains: ['${IDENTIFY_HOST}'], excludedResourceTypes: ['websocket'] }
  }] });
  await chrome.scripting.unregisterContentScripts();
  if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
})`;

/** Hồ sơ thường: dùng tiện ích kèm sẵn nên chạy song song được với tiện ích của người dùng. */
export class ExtensionAdBlocker implements AdBlocker {
  ready: Promise<void> = Promise.resolve();
  problem: string | null = null;
  private id: string | null = null;
  private applied = '';
  private queue: Promise<void> = Promise.resolve();

  constructor(private session: Session, private lists: AdLists) {}

  apply(prefs: Preferences): Promise<void> {
    const wanted = wantedFrom(prefs);
    const first = this.applied === '';
    const key = JSON.stringify(wanted);
    if (key === this.applied) return this.queue;
    this.applied = key;
    this.queue = this.queue.then(() => this.change(wanted)).then(() => {
      this.problem = null;
    }, (error: unknown) => {
      console.error('[webcrm] Không bật được phần chặn quảng cáo:', error);
      this.problem = error instanceof Error ? error.message : String(error);
      this.applied = 'lỗi';
    });
    if (first) this.ready = this.queue;
    return this.queue;
  }

  reapply(prefs: Preferences): Promise<void> {
    this.applied = 'lại';
    return this.apply(prefs);
  }

  private async change({ on, allowed, doNotTrack }: Wanted): Promise<void> {
    // Vẫn nạp khi đã tắt chặn quảng cáo, vì tiện ích này còn xưng tên WebCRM ở trang đăng nhập Google.
    this.id ??= (await extensionsOf(this.session).loadExtension(this.lists.folder(), { allowFileAccess: false })).id;
    const { noGeneric = [], noHiding = [] } = this.lists.filters ?? {};
    const common = { runAt: 'document_start', persistAcrossSessions: false };
    const everywhere = { matches: ['http://*/*', 'https://*/*'], ...common };
    const except = (...sites: string[]): object => {
      const list = pages([...allowed, ...sites]);
      return list.length ? { excludeMatches: list } : {};
    };
    await this.inside(`${CONFIGURE}(${JSON.stringify({
      rulesets: [...(on ? ['ads'] : []), ...(doNotTrack ? ['signals'] : [])],
      sites: allowed,
      userAgent: withOwnName(this.session.getUserAgent()),
      scripts: [
        ...(passkeysWork(process.platform) ? [] : [{ id: 'passkey', js: ['passkeys.js'], ...everywhere, allFrames: true, world: 'MAIN' }]),
        ...(!on ? [] : [
        { id: 'chung', css: ['hide.css'], ...everywhere, ...except(...noHiding, ...noGeneric) },
        { id: 'rieng', js: ['hide.js'], ...everywhere, ...except(...noHiding) },
        { id: 'youtube', js: ['youtube.js'], matches: pages(YOUTUBE), ...except(), ...common, allFrames: true, world: 'MAIN' }
        ])
      ]
    })})`);
  }

  /** Chạy một đoạn mã trong trang của tiện ích kèm sẵn, nơi có các hàm chrome.*. */
  private async inside<T>(code: string): Promise<T> {
    const { webContents } = new WebContentsView({ webPreferences: { session: this.session, sandbox: true } });
    try {
      await webContents.loadURL(`chrome-extension://${this.id}/manifest.json`);
      return (await webContents.executeJavaScript(code)) as T;
    } finally {
      webContents.close();
    }
  }

  async count(contents: WebContents, since: number): Promise<number | null> {
    // Electron 32 không cho hỏi theo tab.
    if (!MODERN || !this.id) return null;
    try {
      return await this.inside<number>(`chrome.declarativeNetRequest.getMatchedRules({ tabId: ${contents.id}, minTimeStamp: ${since} }).then(({ rulesMatchedInfo }) =>
        rulesMatchedInfo.filter(({ rule }) => rule.rulesetId === 'ads' && rule.ruleId < ${ALLOW_FROM}).length)`);
    } catch {
      // Chromium chỉ cho hỏi 20 lần trong 10 phút.
      return null;
    }
  }

  dispose(): void {}
}

const TYPES: Partial<Record<Electron.OnBeforeRequestListenerDetails['resourceType'], ResourceType>> = {
  mainFrame: 'main_frame', subFrame: 'sub_frame', stylesheet: 'stylesheet', script: 'script', image: 'image', font: 'font', object: 'object',
  xhr: 'xmlhttprequest', ping: 'ping', cspReport: 'csp_report', media: 'media', webSocket: 'websocket'
};

/**
 * Phiên riêng tư: Chromium không cho nạp tiện ích vào đó, và cũng không có tiện ích nào của người dùng để làm hỏng,
 * nên nghe webRequest. Phần ẩn quảng cáo là một preload chỉ chứa dữ liệu của bộ lọc, không đưa hàm nào cho trang.
 */
export class PrivateAdBlocker implements AdBlocker {
  readonly ready = Promise.resolve();
  readonly problem = null;
  private allowed: string[] = [];
  private counts = new WeakMap<WebContents, number>();
  private registered: string | null = null;

  /** `script`: nơi ghi file preload của phiên này. */
  constructor(private session: Session, private lists: AdLists, private script: string) {}

  async apply(prefs: Preferences): Promise<void> {
    const { on, allowed } = wantedFrom(prefs);
    this.allowed = allowed;
    const { matcher } = this.lists;
    if (!on || !matcher) {
      this.session.webRequest.onBeforeRequest(null);
      return this.register(null);
    }
    this.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
      const contents = details.webContents;
      const type = TYPES[details.resourceType] ?? 'other';
      if (type === 'main_frame') {
        if (contents) this.counts.set(contents, 0);
        return callback({});
      }
      const page = siteOf(contents?.getURL() ?? '');
      if (page && this.allowed.some((s) => belongsTo(page, s))) return callback({});
      const from = type === 'sub_frame' ? details.frame?.parent?.url : details.frame?.url;
      const cancel = matcher.blocks({ url: details.url, type, initiator: siteOf(from ?? '') || page });
      if (cancel && contents) this.counts.set(contents, (this.counts.get(contents) ?? 0) + 1);
      callback({ cancel });
    });
    this.register(this.preload());
  }

  reapply(prefs: Preferences): Promise<void> {
    return this.apply(prefs);
  }

  private preload(): string {
    const { noGeneric = [], noHiding = [] } = this.lists.filters ?? {};
    const sites = JSON.stringify({ off: [...this.allowed, ...noHiding], noGeneric, youtube: YOUTUBE });
    return `const { webFrame } = require('electron');
      const sites = ${sites};
      const on = (list) => list.some((s) => location.hostname === s || location.hostname.endsWith('.' + s));
      if (/^https?:$/.test(location.protocol) && !on(sites.off)) {
        if (!on(sites.noGeneric)) webFrame.insertCSS(${JSON.stringify(this.lists.hideCss)}, { cssOrigin: 'user' });
        ${this.lists.hideScript}
        if (on(sites.youtube)) void webFrame.executeJavaScript(${JSON.stringify(youtubeScript)});
      }`;
  }

  private register(code: string | null): void {
    const modern = 'registerPreloadScript' in this.session;
    if (this.registered && modern) this.session.unregisterPreloadScript(this.registered);
    this.registered = null;
    if (code) {
      mkdirSync(dirname(this.script), { recursive: true });
      writeFileSync(this.script, code);
      if (modern) this.registered = this.session.registerPreloadScript({ type: 'frame', filePath: this.script });
    }
    if (modern) return;
    // setPreloads thay cả danh sách, nên phải giữ lại preload của các phần khác.
    const old = this.session as unknown as { getPreloads(): string[]; setPreloads(paths: string[]): void };
    old.setPreloads([...old.getPreloads().filter((p) => p !== this.script), ...(code ? [this.script] : [])]);
  }

  async count(contents: WebContents): Promise<number> {
    return this.counts.get(contents) ?? 0;
  }

  dispose(): void {
    this.session.webRequest.onBeforeRequest(null);
    this.register(null);
    rmSync(this.script, { force: true });
  }
}
