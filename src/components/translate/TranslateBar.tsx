import { Languages, LoaderCircle, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { isSource, languageName, parseLanguages, SOURCES, type Source } from '../../../shared/translate';
import { useActiveTab, useBrowserStore } from '../../stores/browser-store';
import { setPreference, usePreference } from '../../stores/preferences';
import { formatBytes } from '../../utils/format';

const BUTTON = 'shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium bg-slate-500/15 hover:bg-slate-500/25';
const MAIN = 'shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50';

/** Thanh hỏi dịch, nằm trong khung trình duyệt phía trên trang. */
export function TranslateBar() {
  const state = useBrowserStore((s) => s.translation);
  const tab = useActiveTab();
  const always = usePreference('translate.always');
  const never = usePreference('translate.never');
  const mode = usePreference('translate.mode');
  const [chosen, setChosen] = useState<Source | null>(null);
  const { status, target, progress, bytes, error } = state;
  useEffect(() => setChosen(null), [tab?.id, tab?.url, state.source]);
  if (!state.bar || status === 'none') return null;

  const source = chosen ?? state.source;
  const { translation } = window.webcrm;
  const start = (from: Source): void => void translation.start(from);
  const startAlways = (from: Source): void => {
    void setPreference('translate.never', parseLanguages(never).filter((l) => l !== from).join(','));
    void setPreference('translate.always', [...parseLanguages(always), from].join(',')).then(() => start(from));
  };
  const stopAsking = (from: Source): void => {
    void setPreference('translate.always', parseLanguages(always).filter((l) => l !== from).join(','));
    void setPreference('translate.never', [...parseLanguages(never), from].join(','));
    void translation.showBar(false);
  };
  const isAlways = source !== null && (mode === 'auto' || parseLanguages(always).includes(source));

  let text: ReactNode;
  let actions: ReactNode;
  if (status === 'offer' || status === 'error') {
    text = (
      <>
        {status === 'error' ? <span role="alert" className="text-red-700 dark:text-red-400">{error}</span> : 'Trang này viết bằng'}
        <select
          aria-label="Ngôn ngữ của trang" value={source ?? ''} onChange={(e) => isSource(e.target.value) && setChosen(e.target.value)}
          className="mx-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-900"
        >
          {source === null && <option value="">chọn ngôn ngữ</option>}
          {SOURCES.filter((l) => l !== target).map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
        </select>
      </>
    );
    actions = (
      <>
        {source && !isAlways && status === 'offer' && <button type="button" className={BUTTON} onClick={() => stopAsking(source)}>Không hỏi {languageName(source)} nữa</button>}
        {source && !isAlways && status === 'offer' && <button type="button" className={BUTTON} onClick={() => startAlways(source)}>Luôn dịch {languageName(source)}</button>}
        <button type="button" className={MAIN} disabled={!source} onClick={() => source && start(source)}>{status === 'error' ? 'Thử lại' : `Dịch sang ${languageName(target)}`}</button>
      </>
    );
  } else if (status === 'downloading') {
    text = `Đang tải bộ ngôn ngữ, chỉ cần một lần${bytes ? ` (${formatBytes(bytes)})` : ''}… ${Math.round(progress * 100)}%`;
    actions = <button type="button" className={BUTTON} onClick={() => void translation.restore()}>Hủy</button>;
  } else {
    text = `${status === 'working' ? 'Đang dịch' : 'Đã dịch'} từ ${source ? languageName(source) : ''} sang ${languageName(target)}${status === 'working' ? '…' : '.'}`;
    actions = <button type="button" className={BUTTON} onClick={() => void translation.restore()}>Xem bản gốc</button>;
  }
  const Icon = status === 'downloading' || status === 'working' ? LoaderCircle : Languages;
  return (
    <section aria-label="Dịch trang" className="flex min-h-12 flex-wrap items-center gap-2 border-t border-blue-900/10 bg-white px-3 py-1.5 text-sm text-slate-800 dark:border-white/10 dark:bg-slate-800 dark:text-slate-100">
      <Icon className={`size-5 shrink-0 text-blue-600 dark:text-blue-400 ${Icon === LoaderCircle ? 'animate-spin' : ''}`} aria-hidden />
      <div role="status" className="min-w-0 flex-1 basis-60">{text}</div>
      {actions}
      <button type="button" title="Ẩn thanh này" aria-label="Ẩn thanh dịch" className="grid size-7 shrink-0 place-items-center rounded hover:bg-black/10 dark:hover:bg-white/10" onClick={() => void translation.showBar(false)}>
        <X className="size-4" aria-hidden />
      </button>
    </section>
  );
}

/** Trong thanh địa chỉ: mở lại thanh dịch sau khi đã ẩn. */
export function TranslateButton() {
  const { status, bar } = useBrowserStore((s) => s.translation);
  if (status === 'none') return null;
  const on = status === 'done' || status === 'working';
  return (
    <button
      type="button" title="Dịch trang này" aria-label="Dịch trang này" aria-pressed={bar} onClick={() => void window.webcrm.translation.showBar(!bar)}
      className="-mr-1 grid size-7 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-blue-600/10 dark:text-slate-300"
    >
      <Languages className={`size-4 ${on ? 'text-blue-600 dark:text-blue-400' : ''}`} aria-hidden />
    </button>
  );
}
