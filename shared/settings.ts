/** Cài đặt của mỗi hồ sơ, trang tab mới và dữ liệu website. */
import { resolveInput } from './address';
import { parseSites } from './safety';
import { parseLanguages, TARGETS } from './translate';

export const ACCENTS = ['blue', 'teal', 'green', 'violet', 'rose', 'amber'] as const;
export const BACKGROUNDS = ['default', 'dawn', 'sea', 'forest', 'night', 'image'] as const;
export const LANGUAGES = ['system', 'vi', 'en', 'fr', 'it', 'es', 'de', 'ko', 'ja', 'zh'] as const;

const YES: boolean = true;
const NO: boolean = false;
const oneOf = <T extends string>(initial: T, choices: readonly T[]): { initial: T; choices: readonly T[] } => ({ initial, choices });
const flag = (initial: boolean): { initial: boolean } => ({ initial });
const ASK_OR_DENY = ['ask', 'deny'] as const;

/** Độ rộng bảng trợ lý AI, tính bằng px. */
export const AI_WIDTH = { min: 300, max: 1600 };

/** Mọi cài đặt, giá trị ban đầu và các giá trị được nhận. */
const SPEC = {
  'general.languages': oneOf('system', LANGUAGES),
  'general.homepage': { initial: '' },
  'general.startup': oneOf('restore', ['restore', 'newtab', 'home'] as const),
  'general.checkUpdates': flag(YES),
  'appearance.theme': oneOf('system', ['system', 'light', 'dark'] as const),
  'appearance.accent': oneOf('blue', ACCENTS),
  'appearance.scale': oneOf('100', ['90', '100', '110', '125'] as const),
  'bookmarks.showBar': flag(YES),
  'sidebar.show': flag(NO),
  'ai.button': flag(YES),
  /** Số px do người dùng kéo; rỗng là mức mặc định. */
  'ai.width': { initial: '' },
  'newTab.background': oneOf('default', BACKGROUNDS),
  'newTab.clock': flag(YES),
  'newTab.news': flag(YES),
  'newTab.shortcuts': flag(YES),
  'newTab.favorites': flag(YES),
  'newTab.recent': flag(YES),
  'downloads.showNotification': flag(YES),
  'privacy.blockPopups': flag(YES),
  'privacy.doNotTrack': flag(NO),
  /** DNS bảo mật: khi mạng chặn một trang, luôn dùng, hoặc không dùng. */
  'privacy.secureDns': oneOf('auto', ['auto', 'always', 'off'] as const),
  'ads.block': flag(YES),
  /** Các trang mà người dùng đã tắt chặn quảng cáo, mỗi dòng một tên miền. */
  'ads.allowed': { initial: '' },
  'safety.danger': flag(YES),
  'safety.adult': flag(YES),
  'safety.gambling': flag(YES),
  /** Các trang luôn được mở, mỗi dòng một tên miền. */
  'safety.allowed': { initial: '' },
  'passwords.save': flag(YES),
  'passwords.autofill': flag(YES),
  'privacy.camera': oneOf('ask', ASK_OR_DENY),
  'privacy.microphone': oneOf('ask', ASK_OR_DENY),
  'privacy.geolocation': oneOf('ask', ASK_OR_DENY),
  'privacy.notifications': oneOf('ask', ASK_OR_DENY),
  /** ask: hỏi ở mỗi trang tiếng nước ngoài. auto: dịch luôn. off: chỉ dịch khi bấm nút. */
  'translate.mode': oneOf('ask', ['ask', 'auto', 'off'] as const),
  'translate.target': oneOf('vi', TARGETS),
  /** Mã các ngôn ngữ luôn dịch và không hỏi nữa, cách nhau bằng dấu phẩy. */
  'translate.always': { initial: '' },
  'translate.never': { initial: '' },
  'reader.size': oneOf('20', ['16', '18', '20', '24', '28', '32'] as const),
  'reader.theme': oneOf('white', ['white', 'sepia', 'dark'] as const),
  'tools.devTools': flag(YES),
  /** Số phút một tab không được xem trước khi ngủ; 0 là không bao giờ. */
  'tools.sleepTabs': oneOf('120', ['0', '15', '30', '60', '120', '360'] as const)
};

export type PreferenceKey = keyof typeof SPEC;
export type Preferences = { [K in PreferenceKey]: (typeof SPEC)[K]['initial'] };

export const PREFERENCE_KEYS = Object.keys(SPEC) as PreferenceKey[];
export const DEFAULT_PREFERENCES = Object.fromEntries(
  Object.entries(SPEC).map(([key, { initial }]) => [key, initial])
) as Preferences;

/** Trả về giá trị đã kiểm tra, hoặc undefined khi không nhận được. */
export function parsePreference<K extends PreferenceKey>(key: K, value: unknown): Preferences[K] | undefined {
  const spec: { initial: string | boolean; choices?: readonly string[] } = SPEC[key];
  let parsed: unknown;
  if (key === 'general.homepage') parsed = parseHomepage(value);
  else if (key === 'ai.width') parsed = value === '' || (typeof value === 'string' && /^\d{3,4}$/.test(value) && Number(value) >= AI_WIDTH.min && Number(value) <= AI_WIDTH.max) ? value : undefined;
  else if (key === 'safety.allowed' || key === 'ads.allowed') parsed = typeof value === 'string' && value.length <= 60_000 ? parseSites(value).join('\n') : undefined;
  else if (key === 'translate.always' || key === 'translate.never') parsed = typeof value === 'string' && value.length <= 1000 ? parseLanguages(value).join(',') : undefined;
  else if (spec.choices) parsed = spec.choices.find((c) => c === value);
  else if (typeof value === 'boolean') parsed = value;
  return parsed as Preferences[K] | undefined;
}

/** Chuỗi rỗng là trang tab mới. */
function parseHomepage(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2000) return undefined;
  if (!value.trim()) return '';
  const resolved = resolveInput(value);
  return resolved?.kind === 'url' && /^https?:/.test(resolved.url) ? resolved.url : undefined;
}

export interface SiteLink {
  title: string;
  url: string;
  icon: string | null;
}
export interface ShortcutItem extends SiteLink {
  id: number;
}
export interface FavoriteItem extends SiteLink {
  /** Mã của dấu trang. */
  id: number;
}
/** Đủ để đưa một dấu trang vừa xóa về đúng chỗ cũ. */
export interface RemovedFavorite extends SiteLink {
  folderId: number;
  index: number;
  createdAt: number;
}
export interface NewTabData {
  shortcuts: ShortcutItem[];
  favorites: FavoriteItem[];
  recent: SiteLink[];
}
export interface SiteData {
  site: string;
  cookies: number;
}

/** Ảnh nền đã được giao diện thu nhỏ và nén thành JPEG. */
export const BACKGROUND_IMAGE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
export const BACKGROUND_IMAGE_MAX = 990_000;
