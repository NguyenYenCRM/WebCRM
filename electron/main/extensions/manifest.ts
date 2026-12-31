/** Đọc và kiểm tra manifest.json, rồi diễn giải quyền của tiện ích thành lời cho người dùng. */

export interface Manifest {
  manifest_version: 2 | 3;
  name: string;
  version: string;
  description?: string;
  key?: string;
  default_locale?: string;
  permissions?: string[];
  optional_permissions?: string[];
  host_permissions?: string[];
  icons?: Record<string, string>;
  action?: { default_icon?: string | Record<string, string> };
  browser_action?: { default_icon?: string | Record<string, string> };
  content_scripts?: { matches?: string[] }[];
  options_page?: string;
  options_ui?: { page?: string };
  declarative_net_request?: { rule_resources?: unknown[] };
  chrome_url_overrides?: Record<string, string>;
  side_panel?: unknown;
  omnibox?: unknown;
  commands?: unknown;
  background?: { service_worker?: string };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function parseJson(text: string): unknown {
  try {
    // Một số tiện ích có chú thích // ở đầu dòng; Chrome cũng chấp nhận.
    return JSON.parse(text.replace(/^\uFEFF/, '').replace(/^\s*\/\/.*$/gm, ''));
  } catch {
    throw new Error('File manifest.json của tiện ích bị hỏng.');
  }
}

/** Giữ nguyên mọi phần khác của manifest, kể cả phần WebCRM không đọc. */
export const withKey = (text: string, key: string): string => JSON.stringify({ ...(parseJson(text) as object), key });

export function parseManifest(text: string): Manifest {
  const raw = parseJson(text);
  if (!isRecord(raw) || typeof raw['name'] !== 'string' || typeof raw['version'] !== 'string' || !/^\d+(\.\d+){0,3}$/.test(raw['version'])) {
    throw new Error('File manifest.json của tiện ích thiếu tên hoặc phiên bản.');
  }
  if (raw['manifest_version'] !== 2 && raw['manifest_version'] !== 3) throw new Error('Tiện ích này dùng định dạng mà WebCRM không hỗ trợ.');
  if ('theme' in raw) throw new Error('Đây là giao diện (theme) của Chrome, không phải tiện ích.');
  if ('app' in raw) throw new Error('Đây là ứng dụng Chrome đời cũ, không phải tiện ích.');
  const manifest = raw as unknown as Manifest;
  for (const key of ['permissions', 'optional_permissions', 'host_permissions'] as const) if (key in raw) manifest[key] = strings(raw[key]);
  manifest.content_scripts = (Array.isArray(raw['content_scripts']) ? raw['content_scripts'] : []).filter(isRecord).map((c) => ({ matches: strings(c['matches']) }));
  return manifest;
}

const isHost = (p: string): boolean => p === '<all_urls>' || p.includes('://');

/** Mọi website mà tiện ích chạm tới được, dù qua quyền hay qua mã chèn vào trang. */
export function hostsOf(m: Manifest): string[] {
  return [...new Set([...(m.host_permissions ?? []), ...(m.permissions ?? []).filter(isHost), ...(m.content_scripts ?? []).flatMap((c) => c.matches ?? [])])];
}

const hostName = (pattern: string): string => /^[^:]+:\/\/([^/]*)/.exec(pattern)?.[1]?.replace(/^\*\./, '') ?? '';

function hostText(patterns: string[]): string | null {
  if (patterns.length === 0) return null;
  const names = [...new Set(patterns.map(hostName))];
  if (patterns.includes('<all_urls>') || names.some((n) => n === '*' || n === '')) return 'Đọc và thay đổi dữ liệu của bạn trên mọi website, gồm cả những gì bạn gõ';
  const shown = names.slice(0, 5).join(', ');
  return `Đọc và thay đổi dữ liệu của bạn trên ${shown}${names.length > 5 ? ` và ${names.length - 5} website khác` : ''}`;
}

const TEXT: Record<string, string> = {
  tabs: 'Đọc địa chỉ và tiêu đề các tab đang mở',
  webNavigation: 'Biết bạn đi tới những trang nào',
  webRequest: 'Xem các yêu cầu mạng của website được phép',
  webRequestBlocking: 'Chặn hoặc sửa các yêu cầu mạng của website được phép',
  declarativeNetRequest: 'Chặn nội dung trên mọi trang',
  declarativeNetRequestWithHostAccess: 'Chặn nội dung trên website được phép',
  cookies: 'Đọc và sửa cookie, gồm cả cookie đăng nhập, của website được phép',
  notifications: 'Hiện thông báo',
  nativeMessaging: 'Trao đổi với ứng dụng khác trên máy',
  clipboardRead: 'Đọc nội dung bạn đã sao chép',
  clipboardWrite: 'Thay nội dung bạn đã sao chép',
  management: 'Quản lý các tiện ích khác',
  history: 'Đọc và sửa lịch sử duyệt web',
  bookmarks: 'Đọc và sửa dấu trang',
  downloads: 'Quản lý file tải xuống',
  geolocation: 'Biết vị trí của bạn',
  debugger: 'Điều khiển trang qua công cụ gỡ lỗi',
  proxy: 'Đổi cài đặt proxy',
  privacy: 'Đổi cài đặt riêng tư'
};

export function describePermissions(names: string[], hosts: string[]): string[] {
  const host = hostText(hosts);
  return [...(host ? [host] : []), ...new Set(names.flatMap((p) => (Object.hasOwn(TEXT, p) ? [TEXT[p]!] : [])))];
}
export const permissionsOf = (m: Manifest): string[] => describePermissions(m.permissions ?? [], hostsOf(m));

/** Các API đã thử và không có trong Electron. */
const MISSING: Record<string, string> = {
  sidePanel: 'thanh bên của tiện ích', userScripts: 'chạy mã do người dùng tự viết', identity: 'đăng nhập bằng tài khoản Google',
  history: 'đọc lịch sử', bookmarks: 'đọc dấu trang', downloads: 'tự tải file', proxy: 'đổi proxy', privacy: 'đổi cài đặt riêng tư',
  sessions: 'khôi phục tab', tabGroups: 'nhóm tab', debugger: 'điều khiển trang qua công cụ gỡ lỗi', tabCapture: 'quay tab',
  desktopCapture: 'quay màn hình', pageCapture: 'lưu trang', tts: 'đọc thành tiếng', idle: 'biết khi bạn rời máy', fontSettings: 'đổi phông chữ'
};

/** `modern`: Electron từ bản 35, có đủ chỗ nối cho service worker. */
export function limitsOf(m: Manifest, modern: boolean): string[] {
  const limits: string[] = [];
  const missing = [...new Set([...(m.permissions ?? []), ...(m.side_panel ? ['sidePanel'] : [])])].flatMap((p) => (Object.hasOwn(MISSING, p) ? [MISSING[p]!] : []));
  if (missing.length) limits.push(`WebCRM chưa hỗ trợ: ${missing.join(', ')}.`);
  if (m.permissions?.includes('activeTab') && !m.content_scripts?.length && ![...m.permissions, ...(m.host_permissions ?? [])].some((p) => p === '<all_urls>' || p.includes('://'))) {
    limits.push('Tiện ích chỉ đọc trang khi bạn bấm nút của nó, và WebCRM chưa hỗ trợ cách này, nên nó có thể không làm được gì trên trang.');
  }
  if (m.chrome_url_overrides) limits.push('Tiện ích không thay được trang tab mới của WebCRM.');
  if (m.commands) limits.push('Phím tắt của tiện ích không chạy.');
  if (!modern && m.manifest_version === 3 && m.background?.service_worker) limits.push('Trên bản WebCRM cho máy Mac cũ, phần chạy nền của tiện ích này thiếu nhiều chức năng.');
  return limits;
}

/** Tiện ích cần lọc mạng: Electron chỉ cho chạy khi ứng dụng không tự nghe webRequest. */
export const filtersNetwork = (m: Manifest): boolean =>
  (m.permissions ?? []).some((p) => p === 'webRequest' || p.startsWith('declarativeNetRequest'));

export function iconPath(m: Manifest, size = 48): string | null {
  const own = m.icons ?? m.action?.default_icon ?? m.browser_action?.default_icon;
  if (typeof own === 'string') return own;
  if (!isRecord(own)) return null;
  const sizes = Object.keys(own).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const best = sizes.find((s) => s >= size) ?? sizes.at(-1);
  const path = best === undefined ? undefined : own[String(best)];
  return typeof path === 'string' ? path : null;
}
export const optionsPage = (m: Manifest): string | null => m.options_ui?.page ?? m.options_page ?? null;

/** Thay __MSG_tên__ bằng chữ trong _locales, ưu tiên tiếng Việt. */
export function localize(m: Manifest, text: string, read: (path: string) => string | null): string {
  return text.replace(/__MSG_([\w@]+)__/g, (whole, name: string) => {
    for (const locale of ['vi', m.default_locale ?? 'en', 'en']) {
      const file = read(`_locales/${locale}/messages.json`);
      if (!file) continue;
      try {
        const messages = JSON.parse(file.replace(/^\uFEFF/, '')) as Record<string, { message?: unknown }>;
        const key = Object.keys(messages).find((k) => k.toLowerCase() === name.toLowerCase());
        const message = key ? messages[key]?.message : undefined;
        if (typeof message === 'string') return message;
      } catch {
        // Bản dịch hỏng thì dùng ngôn ngữ kế tiếp.
      }
    }
    return whole;
  });
}
