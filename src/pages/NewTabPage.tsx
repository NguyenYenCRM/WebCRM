import { SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useBackground } from '../components/newtab/Background';
import { NewsColumns } from '../components/newtab/NewsColumns';
import { showSettingsSection } from './settings-section';
import { usePreference } from '../stores/preferences';

const TIME = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
const DATE = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wait = (): void => {
      timer = setTimeout(() => {
        setNow(new Date());
        wait();
      }, 60_000 - (Date.now() % 60_000));
    };
    wait();
    return () => clearTimeout(timer);
  }, []);
  return (
    <time dateTime={now.toISOString()} className="mt-4 text-center">
      <span className="block text-4xl font-light tabular-nums">{TIME.format(now)}</span>
      <span className="mt-1 block text-sm text-slate-600 first-letter:uppercase dark:text-slate-300">{DATE.format(now)}</span>
    </time>
  );
}

/** Do giao diện vẽ, không nằm trong tab, nên website không thể đọc được gì ở đây. */
export function NewTabPage() {
  const { dark, style } = useBackground();
  const clock = usePreference('newTab.clock');
  const news = usePreference('newTab.news');
  return (
    <main data-dark={dark || undefined} style={style} className="relative h-full overflow-y-auto text-slate-800 dark:text-slate-100">
      <div className="flex min-h-full flex-col items-center px-6 pt-6 pb-16">
        <img src="/logo.svg" alt="" className="size-24" draggable={false} />
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">WebCRM</h1>
        {clock && <Clock />}
        {news && <NewsColumns />}
      </div>
      <button
        type="button"
        onClick={() => showSettingsSection('newtab')}
        className="glass fixed right-4 bottom-4 flex h-9 items-center gap-2 rounded-full border border-white/60 px-4 text-sm shadow-sm hover:brightness-105 dark:border-white/10"
      >
        <SlidersHorizontal className="size-4" aria-hidden /> Tùy chỉnh
      </button>
    </main>
  );
}
