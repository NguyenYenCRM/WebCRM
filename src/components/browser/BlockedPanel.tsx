import { ArrowLeft, Ban, ShieldAlert } from 'lucide-react';
import { BLOCK_TEXT, siteOf, type SafetyCategory } from '../../../shared/safety';

/** Trang cảnh báo thay cho website bị chặn. Website chưa hề được tải. */
export function BlockedPanel({ url, category }: { url: string; category: SafetyCategory }) {
  const danger = category === 'danger';
  const Icon = danger ? ShieldAlert : Ban;
  const { title, text } = BLOCK_TEXT[category];
  return (
    <section role="alert" className={`grid h-full place-items-center overflow-y-auto p-8 ${danger ? 'bg-red-700 text-white' : 'bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100'}`}>
      <div className="max-w-lg select-text">
        <Icon className={`size-12 ${danger ? '' : 'text-blue-600 dark:text-blue-400'}`} aria-hidden />
        <h1 className="mt-4 text-2xl font-semibold">{title}</h1>
        <p className="mt-3 font-medium break-all">{siteOf(url)}</p>
        <p className={`mt-2 ${danger ? 'text-red-50' : 'text-slate-600 dark:text-slate-300'}`}>{text}</p>
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void window.webcrm.command('leave-blocked')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium ${danger ? 'bg-white text-red-800 hover:bg-red-50' : 'bg-blue-600 text-white hover:bg-blue-700'}`}
          >
            <ArrowLeft className="size-4" aria-hidden /> Quay lại
          </button>
          {danger && <button type="button" onClick={() => void window.webcrm.command('open-anyway')} className="rounded-lg px-4 py-2 text-sm text-red-50 underline hover:bg-white/10">Tôi hiểu rủi ro, vẫn mở</button>}
        </div>
      </div>
    </section>
  );
}
