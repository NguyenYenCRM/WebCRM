import { getDomain } from 'tldts';
import type { Condition, ResourceType } from './filters';

export interface AdRequest {
  url: string;
  /** null: cửa sổ mới, không xét loại. */
  type: ResourceType | null;
  /** Tên máy chủ của trang gửi yêu cầu; rỗng khi không biết. */
  initiator: string;
}

/** "a.b.c" gồm a.b.c, b.c và c. */
function* namesOf(host: string): Generator<string> {
  for (let name = host; name; name = name.includes('.') ? name.slice(name.indexOf('.') + 1) : '') yield name;
}
const within = (host: string, domains: Set<string>): boolean => {
  for (const name of namesOf(host)) if (domains.has(name)) return true;
  return false;
};
const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).hostname : '');

/** Mẫu địa chỉ kiểu "||ten.com/quang-cao^" thành biểu thức chính quy. */
export function patternOf(filter: string, caseSensitive = false): RegExp {
  let body = filter;
  let start = '';
  let end = '';
  if (body.startsWith('||')) {
    start = '^[a-z][a-z0-9+.-]*:\\/\\/(?:[^/?#]*\\.)?';
    body = body.slice(2);
  } else if (body.startsWith('|')) {
    start = '^';
    body = body.slice(1);
  }
  if (body.endsWith('|')) {
    end = '$';
    body = body.slice(0, -1);
  }
  const source = body.replace(/[.+?${}()|[\]\\/]/g, '\\$&').replace(/\*+/g, '.*').replace(/\^/g, '(?:[^a-zA-Z0-9_.%-]|$)');
  return new RegExp(start + source + end, caseSensitive ? '' : 'i');
}

interface Rule extends Omit<Condition, 'initiatorDomains' | 'excludedInitiatorDomains'> {
  from: Set<string> | null;
  notFrom: Set<string> | null;
  pattern?: RegExp;
}

/** Xếp quy tắc theo tên miền hoặc theo một từ trong địa chỉ, nên mỗi yêu cầu chỉ phải thử vài quy tắc. */
class RuleIndex {
  private byDomain = new Map<string, Rule[]>();
  private byWord = new Map<string, Rule[]>();
  private rest: Rule[] = [];

  constructor(conditions: readonly Condition[]) {
    const add = (map: Map<string, Rule[]>, key: string, rule: Rule): void => {
      const list = map.get(key);
      if (list) list.push(rule);
      else map.set(key, [rule]);
    };
    for (const { initiatorDomains, excludedInitiatorDomains, ...condition } of conditions) {
      const rule: Rule = {
        ...condition, from: initiatorDomains ? new Set(initiatorDomains) : null, notFrom: excludedInitiatorDomains ? new Set(excludedInitiatorDomains) : null
      };
      if (rule.requestDomains) {
        for (const name of rule.requestDomains) add(this.byDomain, name, rule);
        continue;
      }
      // Chỉ từ có ranh giới rõ ở cả hai đầu mới chắc chắn đứng riêng trong địa chỉ.
      const words = [...(rule.urlFilter ?? '').toLowerCase().matchAll(/(?<=[^a-z0-9%*])[a-z0-9%]{2,}(?=[^a-z0-9%*])/g)].map(([w]) => w);
      const word = words.sort((a, b) => b.length - a.length)[0];
      if (word) add(this.byWord, word, rule);
      else this.rest.push(rule);
    }
  }

  matches(request: AdRequest, host: string, third: boolean): boolean {
    const fits = (rule: Rule): boolean => this.fits(rule, request, third);
    for (const name of namesOf(host)) if (this.byDomain.get(name)?.some(fits)) return true;
    const words = new Set(request.url.toLowerCase().match(/[a-z0-9%]+/g));
    for (const word of words) if (this.byWord.get(word)?.some(fits)) return true;
    return this.rest.some(fits);
  }

  private fits(rule: Rule, { url, type, initiator }: AdRequest, third: boolean): boolean {
    if (type) {
      if (rule.resourceTypes ? !rule.resourceTypes.includes(type) : rule.excludedResourceTypes ? rule.excludedResourceTypes.includes(type) : type === 'main_frame') return false;
    }
    if (rule.domainType && (rule.domainType === 'thirdParty') !== third) return false;
    if (rule.from && !within(initiator, rule.from)) return false;
    if (rule.notFrom && within(initiator, rule.notFrom)) return false;
    if (!rule.urlFilter) return true;
    rule.pattern ??= patternOf(rule.urlFilter, rule.isUrlFilterCaseSensitive);
    return rule.pattern.test(url);
  }
}

/** Trả lời như declarativeNetRequest, cho những chỗ tiện ích không chạy: cửa sổ riêng tư và cửa sổ bật lên. */
export class AdMatcher {
  private block: RuleIndex;
  private allow: RuleIndex;

  constructor(block: readonly Condition[], allow: readonly Condition[]) {
    this.block = new RuleIndex(block);
    this.allow = new RuleIndex(allow);
  }

  blocks(request: AdRequest): boolean {
    const host = hostOf(request.url);
    if (!host) return false;
    const third = (getDomain(host) ?? host) !== (getDomain(request.initiator) ?? request.initiator);
    return this.block.matches(request, host, third) && !this.allow.matches(request, host, third);
  }
}
