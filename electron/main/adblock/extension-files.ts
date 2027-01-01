import { createHash } from 'node:crypto';
import { PASSKEY_FRAME_SCRIPT } from '../../../shared/passkeys';
import type { AdFilters } from './filters';
import hideScript from './hide.js?raw';
import youtubeScript from './youtube.js?raw';

/** Khóa cố định nên mã của tiện ích kèm sẵn luôn như nhau trên mọi máy. */
const KEY = createHash('sha256').update('webcrm:chan-quang-cao').digest('base64');
/** Quy tắc cho phép có số từ đây trở lên, để khi đếm không tính nhầm là đã chặn. */
export const ALLOW_FROM = 1_000_000;
export const YOUTUBE = ['youtube.com', 'youtube-nocookie.com'];
export { youtubeScript };

const ruleset = (filters: AdFilters): unknown[] => [
  ...filters.block.map((condition, i) => ({ id: i + 1, priority: 1, action: { type: 'block' }, condition })),
  ...filters.allow.map((condition, i) => ({ id: ALLOW_FROM + i, priority: 2, action: { type: 'allow' }, condition }))
];
const signal = (header: string): object => ({ header, operation: 'set', value: '1' });

export const hideCss = ({ generic }: AdFilters): string => generic.map((s) => `${s}{display:none!important}`).join('\n');
export const hideSpecific = ({ specific, unhide }: AdFilters): string =>
  // Dùng hàm để các dấu $ trong bộ chọn không bị hiểu là ký hiệu thay thế.
  hideScript.replace('__WEBCRM_DATA__', () => JSON.stringify(JSON.stringify({ specific, unhide })));

/**
 * WebCRM chặn quảng cáo bằng một tiện ích Chromium của chính nó, không bằng session.webRequest: chỉ một bộ nghe ở đó là mọi
 * tiện ích lọc mạng mà người dùng đã cài ngừng chạy.
 */
export function extensionFiles(filters: AdFilters): Record<string, string> {
  return {
    'ads.json': JSON.stringify(ruleset(filters)),
    'signals.json': JSON.stringify([{
      id: 1, priority: 100, action: { type: 'modifyHeaders', requestHeaders: [signal('dnt'), signal('sec-gpc')] },
      condition: { urlFilter: '|http', excludedResourceTypes: ['websocket'] }
    }]),
    'hide.css': hideCss(filters),
    'hide.js': hideSpecific(filters),
    'youtube.js': youtubeScript,
    'passkeys.js': PASSKEY_FRAME_SCRIPT,
    // Ghi sau cùng: có file này nghĩa là thư mục đã đủ.
    'manifest.json': JSON.stringify({
      manifest_version: 3, name: 'WebCRM chặn quảng cáo', version: '1.0', key: KEY,
      permissions: ['declarativeNetRequest', 'declarativeNetRequestFeedback', 'scripting'], host_permissions: ['<all_urls>'],
      declarative_net_request: { rule_resources: [{ id: 'ads', enabled: false, path: 'ads.json' }, { id: 'signals', enabled: false, path: 'signals.json' }] }
    })
  };
}

/** Đổi khi cách tạo file đổi, để bản WebCRM mới không dùng lại thư mục của bản cũ. */
export const TEMPLATE = createHash('sha256').update(JSON.stringify(extensionFiles({
  format: 1, version: '', block: [{ urlFilter: 'a' }], allow: [{ urlFilter: 'a' }], popup: [], popupAllow: [], generic: ['a'], specific: {}, unhide: {}, noGeneric: [], noHiding: []
}))).digest('hex').slice(0, 8);
