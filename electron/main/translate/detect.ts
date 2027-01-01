import { eld } from 'eld/extrasmall';
import { isSource, type Source } from '../../../shared/translate';

/** Dưới mức này thì đoán theo chữ không đáng tin. */
const MIN_LETTERS = 60;
const SAME: Record<string, Source> = { nb: 'no', nn: 'no', hr: 'hbs', sr: 'hbs', bs: 'hbs', sh: 'hbs', iw: 'he', in: 'id', fil: 'tl' };
/** Những chữ chỉ có ở một trong hai lối viết tiếng Trung. */
const TRADITIONAL = /[們國這對說會學發個來時為後與過還電話書長門開關點]/g;
const SIMPLIFIED = /[们国这对说会学发个来时为后与过还电话书长门开关点]/g;

/** Mã ngôn ngữ mà trang tự khai, ví dụ "en-US". */
export function declaredLanguage(tag: string): Source | null {
  const [base = '', ...rest] = tag.trim().toLowerCase().split(/[-_]/);
  if (base === 'zh' && rest.some((r) => r === 'hant' || r === 'tw' || r === 'hk' || r === 'mo')) return 'zh_hant';
  const code = SAME[base] ?? base;
  return isSource(code) ? code : null;
}

/**
 * Nhận ra ngôn ngữ của trang. Nhiều trang khai lang="en" theo mẫu có sẵn dù viết bằng tiếng khác,
 * nên chữ trên trang được tin hơn khi có đủ để đoán.
 */
export function detectLanguage(declared: string, text: string): Source | null {
  const hint = declaredLanguage(declared);
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0;
  if (letters + cjk * 3 < MIN_LETTERS) return letters >= 10 ? hint : null;
  // Trang tiếng Nhật, Hàn, Trung thường chen nhiều chữ La-tinh; chính loại chữ đã cho biết ngôn ngữ.
  if (cjk * 4 > letters) {
    const count = (script: RegExp): number => text.match(script)?.length ?? 0;
    if (count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) > cjk * 0.1) return 'ja';
    if (count(/\p{Script=Hangul}/gu) > cjk * 0.3) return 'ko';
    const traditional = text.match(TRADITIONAL)?.length ?? 0;
    const simplified = text.match(SIMPLIFIED)?.length ?? 0;
    return traditional > simplified ? 'zh_hant' : 'zh';
  }
  const guess = eld.detect(text);
  const found = declaredLanguage(guess.language);
  if (!found || !guess.isReliable()) return hint;
  // Bộ nhận dạng không phân biệt tiếng Indonesia với tiếng Mã Lai, tiếng Galicia với tiếng Bồ Đào Nha.
  if ((found === 'ms' && hint === 'id') || (found === 'pt' && hint === 'gl')) return hint;
  return found;
}
