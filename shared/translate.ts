/** Kiểu dữ liệu, tên ngôn ngữ và API của phần dịch trang web. */

/** Các ngôn ngữ dịch được, theo mã trong danh sách bộ dịch của Mozilla. `hbs`: Serbia, Croatia, Bosnia. */
export const SOURCES = [
  'en', 'zh', 'zh_hant', 'ja', 'ko', 'fr', 'it', 'es', 'de', 'pt', 'ru', 'af', 'ar', 'be', 'bg', 'bn', 'ca', 'cs', 'da', 'el', 'et', 'eu', 'fa', 'fi',
  'gl', 'gu', 'hbs', 'he', 'hi', 'hu', 'id', 'is', 'kn', 'lt', 'lv', 'ml', 'mr', 'ms', 'nl', 'no', 'pl', 'ro', 'sk', 'sl', 'sq', 'sv', 'ta', 'te', 'th',
  'tl', 'tr', 'ug', 'uk', 'ur', 'vi'
] as const;
export type Source = (typeof SOURCES)[number];
export const TARGETS = ['vi', 'en', 'fr', 'it', 'es', 'de'] as const satisfies readonly Source[];
export type Target = (typeof TARGETS)[number];

const NAMES: Record<Source, string> = {
  en: 'Anh', zh: 'Trung (giản thể)', zh_hant: 'Trung (phồn thể)', ja: 'Nhật', ko: 'Hàn', fr: 'Pháp', it: 'Ý', es: 'Tây Ban Nha', de: 'Đức', pt: 'Bồ Đào Nha', ru: 'Nga',
  af: 'Afrikaans', ar: 'Ả Rập', be: 'Belarus', bg: 'Bulgaria', bn: 'Bengal', ca: 'Catalan', cs: 'Séc', da: 'Đan Mạch', el: 'Hy Lạp', et: 'Estonia', eu: 'Basque', fa: 'Ba Tư',
  fi: 'Phần Lan', gl: 'Galicia', gu: 'Gujarat', hbs: 'Serbia-Croatia', he: 'Do Thái', hi: 'Hindi', hu: 'Hungary', id: 'Indonesia', is: 'Iceland', kn: 'Kannada', lt: 'Litva',
  lv: 'Latvia', ml: 'Malayalam', mr: 'Marathi', ms: 'Mã Lai', nl: 'Hà Lan', no: 'Na Uy', pl: 'Ba Lan', ro: 'Romania', sk: 'Slovakia', sl: 'Slovenia', sq: 'Albania', sv: 'Thụy Điển',
  ta: 'Tamil', te: 'Telugu', th: 'Thái', tl: 'Tagalog', tr: 'Thổ Nhĩ Kỳ', ug: 'Duy Ngô Nhĩ', uk: 'Ukraina', ur: 'Urdu', vi: 'Việt'
};
export const languageName = (code: Source): string => `tiếng ${NAMES[code]}`;
export const isSource = (value: unknown): value is Source => SOURCES.includes(value as Source);

/** Danh sách mã ngôn ngữ lưu trong một cài đặt, cách nhau bằng dấu phẩy. */
export const parseLanguages = (text: string): Source[] => [...new Set(text.split(','))].filter(isSource);

/** Trang đăng nhập của các tài khoản lớn: dịch máy sai một câu báo lỗi ở đây dễ làm người dùng hiểu nhầm. */
const SIGN_IN_HOSTS = new Set([
  'accounts.google.com', 'login.microsoftonline.com', 'login.live.com', 'login.microsoft.com', 'appleid.apple.com', 'account.apple.com', 'idmsa.apple.com', 'login.yahoo.com'
]);
/** Không hỏi dịch và không tự dịch; nút dịch trên thanh địa chỉ vẫn dùng được. */
export const isSignInPage = (url: string): boolean => URL.canParse(url) && SIGN_IN_HOSTS.has(new URL(url).hostname);

/** Không có bộ dịch thẳng giữa hai thứ tiếng thì đi qua tiếng Anh. */
export function pairsFor(source: Source, target: Target): string[] {
  if (source === 'en') return [`en-${target}`];
  return target === 'en' ? [`${source}-en`] : [`${source}-en`, `en-${target}`];
}

export interface TranslationState {
  /** none: không có gì để dịch. offer: trang dịch được. downloading: đang tải bộ ngôn ngữ. */
  status: 'none' | 'offer' | 'downloading' | 'working' | 'done' | 'error';
  /** Ngôn ngữ của trang. */
  source: Source | null;
  target: Target;
  /** 0..1 khi đang tải. */
  progress: number;
  /** Dung lượng phải tải; 0 khi chưa biết. */
  bytes: number;
  error: string | null;
  /** Thanh hỏi dịch đang hiện. */
  bar: boolean;
}

export const NO_TRANSLATION: TranslationState = { status: 'none', source: null, target: 'vi', progress: 0, bytes: 0, error: null, bar: false };

export const TRANSLATE_CHANNELS = {
  start: 'webcrm:translate-start',
  restore: 'webcrm:translate-restore',
  bar: 'webcrm:translate-bar',
  installed: 'webcrm:translate-installed',
  clear: 'webcrm:translate-clear'
} as const;

export interface TranslateApi {
  translation: {
    /** Dịch trang đang mở. */
    start(source: Source): Promise<void>;
    /** Trở về bản gốc, hoặc thôi tải bộ ngôn ngữ. */
    restore(): Promise<void>;
    showBar(show: boolean): Promise<void>;
    /** Dung lượng các bộ ngôn ngữ đã tải. */
    installed(): Promise<number>;
    clearInstalled(): Promise<void>;
  };
}
