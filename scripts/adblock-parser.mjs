/** Đổi quy tắc cú pháp Adblock Plus sang dạng declarativeNetRequest của Chromium và danh sách phần tử cần ẩn. */

const TYPES = {
  script: 'script', image: 'image', stylesheet: 'stylesheet', object: 'object', xmlhttprequest: 'xmlhttprequest', subdocument: 'sub_frame',
  ping: 'ping', media: 'media', font: 'font', websocket: 'websocket', other: 'other'
};
const NAME = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;
const WHOLE_DOMAIN = /^\|\|([a-z0-9_.-]+)\^$/;

export function emptyLists() {
  return { block: [], allow: [], popup: [], popupAllow: [], generic: new Set(), specific: new Map(), unhide: new Map(), noGeneric: new Set(), noHiding: new Set(), skipped: 0 };
}

const put = (map, key, value) => map.set(key, (map.get(key) ?? new Set()).add(value));

/** Bộ chọn lấy từ mạng về rồi chèn vào trang, nên chỉ nhận thứ chắc chắn là một bộ chọn. */
const safeSelector = (s) => s.length < 1000 && !/[{}]|\/\*|\*\/|\\$|^\s*@|:-abp-|:(contains|matches-|upward|xpath|remove|style)|<\//.test(s);

function cosmetic(lists, sites, mark, selector) {
  if ((mark !== '##' && mark !== '#@#') || !safeSelector(selector) || selector.startsWith('+js')) return void lists.skipped++;
  const names = sites.toLowerCase().split(',').filter(Boolean);
  const only = names.filter((n) => !n.startsWith('~'));
  const except = names.filter((n) => n.startsWith('~')).map((n) => n.slice(1));
  if (mark === '#@#') return only.forEach((n) => put(lists.unhide, n, selector));
  if (only.length === 0) lists.generic.add(selector);
  for (const name of only) put(lists.specific, name, selector);
  for (const name of except) put(lists.unhide, name, selector);
}

export function parseLine(lists, raw) {
  const line = raw.trim();
  if (!line || line.startsWith('!') || line.startsWith('[')) return;
  const hiding = /^([^\s#/|*]*)(#@?[?$]?#)(.+)$/.exec(line);
  if (hiding) return cosmetic(lists, hiding[1], hiding[2], hiding[3]);

  const allow = line.startsWith('@@');
  let filter = allow ? line.slice(2) : line;
  const at = filter.lastIndexOf('$');
  let options = [];
  if (at >= 0 && /^[\w~,=.|*-]+$/.test(filter.slice(at + 1))) {
    options = filter.slice(at + 1).split(',');
    filter = filter.slice(0, at);
  }
  const skip = () => void lists.skipped++;
  // Quy tắc viết bằng biểu thức chính quy: ít, chậm và Chromium giới hạn số lượng.
  if (filter.length > 1 && filter.startsWith('/') && filter.endsWith('/')) return skip();
  if (!/^[\x21-\x7e]*$/.test(filter)) return skip();

  const condition = {};
  const types = [];
  const notTypes = [];
  let popup = false;
  let page = false;
  let hide = null;
  for (const option of options) {
    const no = option.startsWith('~');
    const [name, value] = (no ? option.slice(1) : option).split('=');
    if (name === 'third-party') condition.domainType = no ? 'firstParty' : 'thirdParty';
    else if (name === 'match-case') condition.isUrlFilterCaseSensitive = true;
    else if (name === 'domain' && value) {
      const names = value.toLowerCase().split('|');
      const only = names.filter((n) => !n.startsWith('~'));
      const initiators = only.filter((n) => NAME.test(n));
      const excluded = names.filter((n) => n.startsWith('~')).map((n) => n.slice(1)).filter((n) => NAME.test(n));
      if (only.length && !initiators.length) return skip();
      if (initiators.length) condition.initiatorDomains = initiators;
      if (excluded.length) condition.excludedInitiatorDomains = excluded;
    } else if (Object.hasOwn(TYPES, name)) (no ? notTypes : types).push(TYPES[name]);
    else if (name === 'popup' && !no) popup = true;
    else if (name === 'document' && !no) page = true;
    else if ((name === 'generichide' || name === 'elemhide') && allow) hide = name;
    else return skip();
  }

  const site = WHOLE_DOMAIN.exec(filter)?.[1];
  const whole = site && NAME.test(site) ? site : null;
  if (hide) return whole ? void (hide === 'elemhide' ? lists.noHiding : lists.noGeneric).add(whole) : skip();
  if (whole) condition.requestDomains = [whole];
  else {
    const text = filter.replace(/^\*+|\*+$/g, '');
    if (text.length < 3 || filter.startsWith('||*')) return skip();
    condition.urlFilter = text;
  }
  if (popup) {
    (allow ? lists.popupAllow : lists.popup).push({ ...condition });
    if (!types.length) return;
  }
  if (page) {
    // Trang được miễn: cho mọi yêu cầu do trang đó gửi đi. Chặn cả trang thì không phải việc của phần này.
    if (allow && whole) lists.allow.push({ initiatorDomains: [whole] });
    if (!types.length) return allow && !whole ? skip() : undefined;
  }
  if (types.length) condition.resourceTypes = types;
  // Không ghi loại nào thì Chromium tự bỏ qua trang chính; ghi loại bị trừ thì phải tự trừ trang chính.
  else if (notTypes.length) condition.excludedResourceTypes = ['main_frame', ...notTypes];
  (allow ? lists.allow : lists.block).push(condition);
}

/** Các quy tắc chỉ khác nhau ở tên miền được gộp làm một, nên hàng chục nghìn tên miền chỉ còn vài chục quy tắc. */
export function merge(conditions) {
  const groups = new Map();
  const rest = new Map();
  for (const { requestDomains, ...other } of conditions) {
    const key = JSON.stringify(other);
    if (requestDomains) requestDomains.forEach((d) => put(groups, key, d));
    else rest.set(key, other);
  }
  return [
    ...[...groups].map(([key, names]) => ({
      ...JSON.parse(key),
      requestDomains: [...names].filter((n) => !n.split('.').some((_, i, labels) => i > 0 && names.has(labels.slice(i).join('.')))).sort()
    })),
    ...rest.values()
  ];
}
