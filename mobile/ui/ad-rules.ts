/** Chuyển bộ lọc quảng cáo của bản máy tính sang dạng mà WebKit trên iPhone hiểu (WKContentRuleList). */
import type { Condition, ResourceType } from '../../electron/main/adblock/filters';

interface Trigger {
  'url-filter': string;
  'url-filter-is-case-sensitive'?: true;
  'resource-type'?: string[];
  'load-type'?: ['first-party' | 'third-party'];
  'if-domain'?: string[];
  'unless-domain'?: string[];
}
export interface WebKitRule { trigger: Trigger; action: { type: 'block' | 'ignore-previous-rules' } }

const TYPES: Partial<Record<ResourceType, string>> = {
  sub_frame: 'document', stylesheet: 'style-sheet', script: 'script', image: 'image', font: 'font', xmlhttprequest: 'fetch', ping: 'ping', media: 'media', websocket: 'websocket', other: 'other'
};
/** Mọi loại trừ trang chính và khung nhúng, vì WebKit gọi chung hai thứ đó là "document". */
const PARTS = Object.values(TYPES).filter((t) => t !== 'document');

const escape = (text: string): string => text.replace(/[.+?${}()|[\]\\/]/g, '\\$&');
const HOST_START = '^[^:]+:(//)?([^/?#]+\\.)?';

/** WebKit không có dấu "hoặc", nên chỗ ngăn cách ở cuối địa chỉ được viết thành một nhóm có hay không đều được. */
export function webkitPattern(filter: string): string {
  let body = filter;
  let start = '';
  let end = '';
  if (body.startsWith('||')) { start = HOST_START; body = body.slice(2); }
  else if (body.startsWith('|')) { start = '^'; body = body.slice(1); }
  if (body.endsWith('|')) { end = '$'; body = body.slice(0, -1); }
  else if (body.endsWith('^')) { end = '([^a-zA-Z0-9_.%-].*)?$'; body = body.slice(0, -1); }
  return start + body.split('^').map((part) => part.split(/\*+/).map(escape).join('.*')).join('[^a-zA-Z0-9_.%-]') + end;
}

export function webkitRules(conditions: readonly Condition[], type: WebKitRule['action']['type']): WebKitRule[] {
  return conditions.flatMap((c) => {
    const filters = c.requestDomains ? c.requestDomains.map((d) => `${HOST_START}${escape(d)}[:/]`) : [c.urlFilter ? webkitPattern(c.urlFilter) : '.*'];
    // WebKit không nhận cả hai điều kiện cùng lúc; điều kiện "chỉ ở các trang này" hẹp hơn nên được giữ.
    const where: Partial<Trigger> = c.initiatorDomains ? { 'if-domain': c.initiatorDomains.map((d) => `*${d}`) } : c.excludedInitiatorDomains ? { 'unless-domain': c.excludedInitiatorDomains.map((d) => `*${d}`) } : {};
    const party = c.domainType === 'thirdParty' ? 'third-party' : c.domainType === 'firstParty' ? 'first-party' : null;
    const all = (Object.keys(TYPES) as ResourceType[]).filter((t) => (c.resourceTypes ? c.resourceTypes.includes(t) : !c.excludedResourceTypes?.includes(t)));
    const parts = all.map((t) => TYPES[t]!).filter((t) => t !== 'document');
    const frames = all.includes('sub_frame');
    const triggers: Partial<Trigger>[] = [];
    // Mở thẳng một trang luôn được tính là cùng bên, nên luật "khác bên" chặn khung nhúng mà không đụng tới trang chính.
    const whole = frames && parts.length === PARTS.length;
    if (whole && party !== 'first-party') triggers.push({ 'load-type': ['third-party'] });
    if (!whole && frames && party !== 'first-party') triggers.push({ 'load-type': ['third-party'], 'resource-type': ['document'] });
    if (parts.length && !(whole && (party === 'third-party' || (c.requestDomains && !c.initiatorDomains && type === 'block')))) {
      triggers.push({ 'resource-type': parts, ...(whole && party === null ? { 'load-type': ['first-party'] as ['first-party'] } : party ? { 'load-type': [party] as [typeof party] } : {}) });
    }
    return filters.flatMap((filter) => triggers.map((t): WebKitRule => ({
      trigger: { 'url-filter': filter, ...(c.isUrlFilterCaseSensitive ? { 'url-filter-is-case-sensitive': true } : {}), ...t, ...where }, action: { type }
    })));
  });
}
