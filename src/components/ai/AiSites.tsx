import { ChevronRight, Copy, KeyRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AI_SITE_INFO, AI_SITES, GOOGLE_NOTE, NO_AI_SITE, type AiSite, type AiSiteState } from '../../../shared/ai-sites';
import { showSettingsSection } from '../../pages/settings-section';
import { useActiveTab } from '../../stores/browser-store';
import { errorText } from '../../utils/errors';
import { IconButton } from '../browser/IconButton';
import { PRIMARY } from '../sidebar/PanelParts';

const SMALL = 'text-xs text-slate-600 dark:text-slate-300';

/** null khi chưa biết, để bảng không nháy danh sách rồi mới mở trang. */
export function useAiSite(): AiSiteState | null {
  const [state, setState] = useState<AiSiteState | null>(null);
  useEffect(() => {
    let received = false;
    const stop = window.webcrm.onAiSite((next) => { received = true; setState(next); });
    void window.webcrm.aiSite.state().then((first) => { if (!received) setState(first); }, () => setState(NO_AI_SITE));
    return stop;
  }, []);
  return state;
}

/** Danh sách AI để chọn và đăng nhập. */
export function SitePicker({ hasKey, onPick }: { hasKey: boolean; onPick: () => void }) {
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
      <div>
        <p className="font-medium">Chọn AI bạn muốn dùng</p>
        <p className={`mt-1 ${SMALL}`}>Đăng nhập bằng tài khoản của bạn ngay trong bảng này, không cần khóa. WebCRM nhớ lựa chọn cho lần sau.</p>
      </div>
      <ul className="space-y-2">
        {AI_SITES.map((site) => {
          const { name, owner, signIn } = AI_SITE_INFO[site];
          return (
            <li key={site}>
              <button
                type="button" aria-label={`Mở ${name}`}
                onClick={() => { onPick(); void window.webcrm.aiSite.choose(site); }}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-300 bg-white p-3 text-left hover:border-blue-500 hover:bg-blue-600/5 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-blue-400/10"
              >
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{name}</span> <span className={SMALL}>của {owner}</span>
                  <span className={`mt-0.5 block ${SMALL}`}>{signIn}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      <p className={SMALL}>{GOOGLE_NOTE}</p>
      <button
        type="button" onClick={() => (hasKey ? void window.webcrm.aiSite.choose('key') : showSettingsSection('ai'))}
        className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[0.8125rem] hover:bg-slate-500/10"
      >
        <KeyRound className="size-4" aria-hidden />{hasKey ? 'Hỏi bằng khóa API đã lưu' : 'Dùng khóa API (nâng cao)'}
      </button>
    </div>
  );
}

/** Khung chứa trang AI. Trang thật là một view nằm đè đúng lên ô trống ở giữa, xem electron/main/ai/site-panel.ts. */
export function SiteFrame({ site, state, tip, onCloseTip, quote }: { site: AiSite; state: AiSiteState; tip: boolean; onCloseTip: () => void; quote: string | null }) {
  const place = useRef<HTMLDivElement>(null);
  const tab = useActiveTab();
  const hasPage = !!tab && !tab.page && !tab.error;
  const [note, setNote] = useState('');
  const { name, owner, signIn } = AI_SITE_INFO[site];

  useEffect(() => {
    const element = place.current;
    if (!element) return;
    const report = (): void => {
      const { x, y, width, height } = element.getBoundingClientRect();
      void window.webcrm.aiSite.place({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
    };
    // Khung phía trên cao lên hay thấp xuống thì ô này cũng đổi chiều cao, nên chỉ cần theo dõi chính nó.
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => {
      observer.disconnect();
      void window.webcrm.aiSite.place(null);
    };
  }, [site]);
  useEffect(() => setNote(''), [quote, tab?.url]);

  const copy = (): void => {
    const paste = window.webcrm.platform === 'darwin' ? 'Cmd+V' : 'Ctrl+V';
    void window.webcrm.aiSite.copy().then(
      () => setTimeout(() => setNote(`Đã chép. Bấm vào ô chat của ${name}, dán bằng ${paste} rồi gửi.`)),
      (reason: unknown) => setNote(errorText(reason))
    );
  };
  return (
    <>
      {tip && (
        <div className="flex items-start gap-1 border-b border-slate-200 bg-blue-50 py-1.5 pr-1 pl-3 dark:border-white/10 dark:bg-slate-800">
          <p className={`min-w-0 flex-1 py-1 ${SMALL}`}>{signIn}{site !== 'gemini' && ` ${GOOGLE_NOTE.split('.')[0]}.`}</p>
          <IconButton icon={X} label="Đóng lời nhắc" onClick={onCloseTip} />
        </div>
      )}
      <div ref={place} className="min-h-0 flex-1">
        {state.error && (
          <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center text-sm dark:bg-slate-900">
            <p>{state.error}</p>
            <button type="button" className={PRIMARY} onClick={() => void window.webcrm.aiSite.command('reload')}>Thử lại</button>
          </div>
        )}
      </div>
      <div className="space-y-1.5 border-t border-slate-200 bg-slate-50 p-2.5 dark:border-white/10 dark:bg-slate-900">
        {quote && (
          <div className="flex items-start gap-1">
            <p className={`line-clamp-2 min-w-0 flex-1 border-l-2 border-blue-600 pl-2 ${SMALL}`}>{quote}</p>
            <IconButton icon={X} label="Bỏ đoạn đã chọn" onClick={() => void window.webcrm.ai.dropQuote()} />
          </div>
        )}
        <button
          type="button" disabled={!hasPage && !quote} onClick={copy}
          className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[0.8125rem] hover:bg-slate-500/10 disabled:opacity-50 dark:border-slate-600"
        >
          <Copy className="size-4" aria-hidden />{quote ? 'Chép đoạn đã chọn để hỏi' : 'Chép trang này để tóm tắt'}
        </button>
        <p role="status" className={SMALL}>{note || `Bạn đang dùng trang chính thức của ${owner}. WebCRM không đọc cuộc trò chuyện này.`}</p>
      </div>
    </>
  );
}
