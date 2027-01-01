import { createContext, useContext, useId, type ReactNode } from 'react';
import type { PreferenceKey, Preferences } from '../../../shared/settings';
import { fold } from '../../utils/fold';
import { setPreference, usePreference } from '../../stores/preferences';

export const BUTTON = 'shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-500/10 dark:border-slate-600';
export const SELECT = 'max-w-64 shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900';

/** Chữ đang tìm trong Cài đặt (đã bỏ dấu); rỗng khi không tìm. Dòng nào không khớp thì tự ẩn. */
export const SettingsQuery = createContext('');
export const matches = (query: string, ...texts: (string | undefined)[]): boolean => {
  const text = fold(texts.join(' '));
  return query.split(/\s+/).every((word) => text.includes(word));
};

export function Card({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  const query = useContext(SettingsQuery);
  // Tên thẻ khớp thì hiện cả thẻ.
  const whole = query !== '' && title !== undefined && matches(query, title, note);
  return (
    <section data-hit={whole || undefined} className={`mb-5 ${query && !whole ? 'not-has-data-hit:hidden' : ''} rounded-2xl border border-slate-200 bg-white px-5 py-2 dark:border-white/10 dark:bg-slate-800`}>
      {title && <h3 className="pt-3 text-sm font-semibold">{title}</h3>}
      {note && <p className="pt-1 text-xs text-slate-600 dark:text-slate-400">{note}</p>}
      <div className="divide-y divide-slate-200 dark:divide-white/10">
        {whole ? <SettingsQuery value="">{children}</SettingsQuery> : children}
      </div>
    </section>
  );
}

/** Một dòng cài đặt: tên và giải thích bên trái, nút điều khiển bên phải. */
export function Row({ label, note, htmlFor, children }: { label: string; note?: string; htmlFor?: string; children: ReactNode }) {
  const query = useContext(SettingsQuery);
  if (query && !matches(query, label, note)) return null;
  return (
    <div data-hit={query ? true : undefined} className="flex min-h-14 items-center justify-between gap-6 py-2.5">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="text-sm">{label}</label>
        {note && <p className="text-xs break-words text-slate-600 dark:text-slate-400">{note}</p>}
      </div>
      {children}
    </div>
  );
}

export function Switch({ id, checked, onChange }: { id: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-blue-600' : 'bg-slate-400 dark:bg-slate-600'}`}
    >
      <span className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </button>
  );
}

type KeysOf<T> = { [K in PreferenceKey]: Preferences[K] extends T ? K : never }[PreferenceKey];

export function Toggle({ name, label, note }: { name: KeysOf<boolean>; label: string; note?: string }) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id} {...(note ? { note } : {})}>
      <Switch id={id} checked={usePreference(name)} onChange={(on) => void setPreference(name, on)} />
    </Row>
  );
}

export function Choice<K extends KeysOf<string>>({ name, label, note, options }: {
  name: K; label: string; note?: string; options: readonly (readonly [Preferences[K], string])[];
}) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id} {...(note ? { note } : {})}>
      <select id={id} className={SELECT} value={usePreference(name)} onChange={(e) => void setPreference(name, e.target.value as Preferences[K])}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </Row>
  );
}
