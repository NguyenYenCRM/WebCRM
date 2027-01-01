/** Phần chặn quảng cáo của giao diện: bật tắt theo trang và trả lời trang cần ẩn những gì. Việc chặn mạng nằm ở phần native. */
import { belongsTo, parseSites, siteOf } from '../../../shared/safety';

/** Lấy ra từ resources/adblock.json.gz, do vite.config.mts ghi vào file `an-quang-cao.js`. */
export interface HideRules {
  generic: string[];
  specific: Record<string, string[]>;
  unhide: Record<string, string[]>;
  noGeneric: string[];
  noHiding: string[];
}
declare global {
  interface Window { webcrmHide?: HideRules }
}

export class Hiding {
  private byToken = new Map<string, string[]>();
  private always: string[] = [];

  constructor(private readonly rules: HideRules) {
    for (const selector of rules.generic) {
      // Chỉ khi cả tên đứng trọn vẹn ở đầu thì trang không có tên đó mới chắc chắn không cần quy tắc này.
      const token = /^[.#][\w-]+(?![\w\\-])/.exec(selector)?.[0];
      if (!token || selector.includes(',')) this.always.push(selector);
      else if (this.byToken.has(token)) this.byToken.get(token)!.push(selector);
      else this.byToken.set(token, [selector]);
    }
  }

  /** Cho trang vừa mở; `more`: trang cần hỏi tiếp bằng tên class và id. */
  start(host: string): { css: string; more: boolean } {
    const on = (sites: string[]): boolean => sites.some((s) => belongsTo(host, s));
    if (on(this.rules.noHiding)) return { css: '', more: false };
    const labels = host.split('.');
    const names = labels.flatMap((_, i) => [
      labels.slice(i).join('.'),
      ...[Math.max(i + 1, labels.length - 2), labels.length - 1].filter((end, k, ends) => end > i && end < labels.length && ends.indexOf(end) === k).map((end) => `${labels.slice(i, end).join('.')}.*`)
    ]);
    const pick = (groups: Record<string, string[]>): string[] => names.flatMap((n) => (Object.hasOwn(groups, n) ? groups[n]! : []));
    const shown = new Set(pick(this.rules.unhide));
    const more = !on(this.rules.noGeneric);
    const css = [...pick(this.rules.specific), ...(more ? this.always : [])].filter((s) => !shown.has(s)).map(hide);
    return { css: [...css, ...[...shown].map((s) => `${s}{display:revert!important}`)].join('\n'), more };
  }

  for(host: string, tokens: readonly string[]): string {
    const labels = host.split('.');
    const shown = new Set(labels.flatMap((_, i) => this.rules.unhide[labels.slice(i).join('.')] ?? []));
    return tokens.flatMap((t) => this.byToken.get(t) ?? []).filter((s) => !shown.has(s)).map(hide).join('\n');
  }
}
const hide = (selector: string): string => `${selector}{display:none!important}`;

let loading: Promise<Hiding | null> | null = null;
/** Bộ lọc nặng vài trăm KB nên chỉ nạp khi có trang cần. */
export function loadHiding(): Promise<Hiding | null> {
  loading ??= new Promise((done) => {
    const script = document.createElement('script');
    script.src = './an-quang-cao.js';
    script.onload = () => done(window.webcrmHide ? new Hiding(window.webcrmHide) : null);
    script.onerror = () => done(null);
    document.head.append(script);
  });
  return loading;
}

export const adsBlockedOn = (url: string, settings: { blockAds: boolean; adsAllowed: string[] }): boolean => {
  const site = siteOf(url);
  return settings.blockAds && !settings.adsAllowed.some((s) => belongsTo(site, s));
};
export function toggleAdsOn(url: string, allowed: string[]): string[] {
  const site = siteOf(url);
  return allowed.some((s) => belongsTo(site, s)) ? allowed.filter((s) => !belongsTo(site, s)) : parseSites([...allowed, site].join('\n'));
}
