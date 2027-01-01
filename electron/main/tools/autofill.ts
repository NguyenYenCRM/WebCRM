import { randomUUID } from 'node:crypto';
import type { WebContents } from 'electron';
import { PEOPLE_MAX, PERSON_FIELD_MAX, PERSON_FIELDS, type Person } from '../../../shared/tools';
import type { ProfileStore } from '../../database';

const KEY = 'autofill.people';
const WORLD = 1019;

/** Bỏ người không có thông tin nào; ném lỗi khi dữ liệu sai dạng. */
export function parsePeople(value: unknown): Person[] {
  if (!Array.isArray(value) || value.length > PEOPLE_MAX) throw new Error(`Chỉ lưu được tối đa ${PEOPLE_MAX} người.`);
  return value.flatMap((item: unknown) => {
    const raw = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    const fields = PERSON_FIELDS.map((f) => {
      const text = raw[f] ?? '';
      if (typeof text !== 'string' || text.length > PERSON_FIELD_MAX) throw new Error('Thông tin không hợp lệ hoặc quá dài.');
      return [f, text.trim()] as const;
    });
    if (fields.every(([, text]) => !text)) return [];
    const id = typeof raw['id'] === 'string' && /^[\w-]{1,64}$/.test(raw['id']) ? raw['id'] : randomUUID();
    return [{ id, ...Object.fromEntries(fields) } as Person];
  });
}

export function listPeople(store: ProfileStore): Person[] {
  try {
    return parsePeople(store.settings.get<unknown>(KEY, []));
  } catch {
    return [];
  }
}

export function savePeople(store: ProfileStore, value: unknown): void {
  store.settings.set(KEY, parsePeople(value));
}

/**
 * Nhận ra ô cần điền theo thuộc tính autocomplete, rồi tới tên, nhãn và chữ gợi ý (đã bỏ dấu).
 * Hàm này được gửi sang trang dưới dạng mã nguồn nên không được dùng biến nào bên ngoài.
 */
export function fillForm(person: Record<string, string>): number {
  const TOKENS: Record<string, string> = {
    name: 'name', tel: 'phone', 'tel-national': 'phone', email: 'email', organization: 'company', 'street-address': 'street', 'address-line1': 'street',
    'address-level4': 'ward', 'address-level3': 'ward', 'address-level2': 'district', 'address-level1': 'city', 'postal-code': 'postcode', country: 'country', 'country-name': 'country'
  };
  const WORDS: [string, RegExp][] = [
    ['email', /e-?mail|thu dien tu/],
    ['phone', /phone|mobile|\btel\b|dien thoai|so dt|\bsdt\b|di dong/],
    ['postcode', /post(al)? ?code|\bzip\b|buu chinh|buu dien/],
    ['company', /company|organi[sz]ation|cong ty|co quan|to chuc|don vi/],
    ['ward', /\bward\b|phuong|\bxa\b/],
    ['district', /district|quan huyen|\bquan\b|\bhuyen\b/],
    ['country', /country|quoc gia|nationality/],
    ['city', /\bcity\b|province|tinh|thanh pho/],
    ['street', /address|street|dia chi|so nha|\bduong\b/],
    ['name', /full ?name|\bname\b|ho ten|ho va ten|\bten\b/]
  ];
  const NOT_PERSON = /user ?name|ten dang nhap|dang nhap|login|search|tim kiem|ma so|captcha|coupon|giam gia|card|(first|last|middle) ?name|ten dem/;
  const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const focused = document.activeElement;
  const scope: ParentNode = (focused instanceof HTMLElement && focused.closest('form')) || document;
  const fieldOf = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string | null => {
    const tokens = el.autocomplete.toLowerCase().split(/\s+/);
    if (tokens.some((t) => /^cc-|password|one-time|username/.test(t))) return null;
    for (const t of tokens) if (TOKENS[t]) return TOKENS[t];
    if (el.type === 'email') return 'email';
    if (el.type === 'tel') return 'phone';
    const label = [...(el.labels ?? [])].map((l) => l.textContent ?? '').join(' ');
    const own = [el.name, el.id, 'placeholder' in el ? el.placeholder : '', el.getAttribute('aria-label') ?? '', label].map(fold);
    if (own.some((t) => NOT_PERSON.test(t))) return null;
    // Nhãn nói rõ hơn tên kỹ thuật của ô, nên xét từ nhãn trở lên.
    for (const text of own.reverse()) for (const [field, pattern] of WORDS) if (text && pattern.test(text)) return field;
    return null;
  };
  // Ô ẩn không được điền: trang có thể giấu chúng để lấy thêm thông tin mà người dùng không biết.
  const visible = (el: HTMLElement): boolean => {
    const box = el.getBoundingClientRect();
    return box.width > 8 && box.height > 8 && box.right > 0 && box.bottom + scrollY > 0
      && el.checkVisibility({ opacityProperty: true, visibilityProperty: true } as CheckVisibilityOptions);
  };
  let filled = 0;
  for (const el of scope.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select')) {
    if (el.disabled || ('readOnly' in el && el.readOnly) || !visible(el)) continue;
    if (el instanceof HTMLInputElement && !/^(text|email|tel|search|)$/.test(el.type)) continue;
    const field = fieldOf(el);
    const value = field ? person[field] : '';
    if (!value) continue;
    if (el instanceof HTMLSelectElement) {
      const option = [...el.options].find((o) => fold(o.text).trim() === fold(value).trim() || fold(o.value).trim() === fold(value).trim());
      if (!option || option.selected) continue;
      el.value = option.value;
    } else {
      if (el.value) continue;
      el.value = value;
    }
    filled++;
    for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }));
  }
  return filled;
}

/** Chạy trong thế giới tách biệt: trang chỉ thấy những ô đã điền, không thấy phần thông tin còn lại. */
export async function fillPage(contents: WebContents, { id: _id, ...person }: Person): Promise<number> {
  const code = `(${fillForm.toString()})(${JSON.stringify(person)})`;
  return Number(await contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]));
}
