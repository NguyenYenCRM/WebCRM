import { gunzipSync } from 'node:zlib';

/** Loại yêu cầu theo cách gọi của declarativeNetRequest. */
export type ResourceType =
  | 'main_frame' | 'sub_frame' | 'stylesheet' | 'script' | 'image' | 'font' | 'object' | 'xmlhttprequest' | 'ping' | 'csp_report' | 'media' | 'websocket' | 'other';

/** Điều kiện của một quy tắc, đúng dạng mà declarativeNetRequest nhận. */
export interface Condition {
  requestDomains?: string[];
  urlFilter?: string;
  isUrlFilterCaseSensitive?: boolean;
  initiatorDomains?: string[];
  excludedInitiatorDomains?: string[];
  resourceTypes?: ResourceType[];
  excludedResourceTypes?: ResourceType[];
  domainType?: 'firstParty' | 'thirdParty';
}

/** Nội dung của adblock.json.gz, do scripts/build-adblock.mjs tạo ra. */
export interface AdFilters {
  format: 1;
  version: string;
  block: Condition[];
  allow: Condition[];
  popup: Condition[];
  popupAllow: Condition[];
  /** Phần tử cần ẩn ở mọi trang. */
  generic: string[];
  /** Phần tử cần ẩn ở từng trang; "ten.*" là mọi đuôi tên miền. */
  specific: Record<string, string[]>;
  unhide: Record<string, string[]>;
  /** Trang không ẩn phần tử chung, và trang không ẩn gì. */
  noGeneric: string[];
  noHiding: string[];
}

const LISTS = ['block', 'allow', 'popup', 'popupAllow', 'generic', 'noGeneric', 'noHiding'] as const;
const MAX_JSON = 60_000_000;
const isSelector = (s: unknown): boolean => typeof s === 'string' && !/[{}]|\/\*|<\//.test(s);

/** Báo lỗi khi file hỏng, để nơi gọi giữ bộ lọc đang dùng. */
export function parseFilters(file: Buffer): AdFilters {
  const data = JSON.parse(gunzipSync(file, { maxOutputLength: MAX_JSON }).toString('utf8')) as AdFilters;
  const good = data.format === 1 && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(data.version)
    && LISTS.every((k) => Array.isArray(data[k])) && data.block.length > 0
    && [data.specific, data.unhide].every((g) => typeof g === 'object' && g !== null)
    && data.generic.every(isSelector) && [data.specific, data.unhide].every((g) => Object.values(g).every((list) => Array.isArray(list) && list.every(isSelector)));
  if (!good) throw new Error('Bộ lọc quảng cáo bị hỏng');
  return data;
}
