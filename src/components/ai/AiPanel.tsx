import { ArrowLeft, ArrowUp, FileText, RotateCw, Settings, Sparkles, Square, SquareArrowOutUpRight, SquarePen, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { EMPTY_CHAT, MAX_QUESTION, PROVIDER_INFO, type AiChat, type AiMessage, type AiSettings } from '../../../shared/ai';
import { AI_SITE_INFO } from '../../../shared/ai-sites';
import { useAiWidth } from '../../hooks/useAiWidth';
import { useLibrary } from '../../hooks/useLibrary';
import { showSettingsSection } from '../../pages/settings-section';
import { useActiveTab } from '../../stores/browser-store';
import { showPanel, usePanelStore } from '../../stores/panel-store';
import { errorText } from '../../utils/errors';
import { IconButton } from '../browser/IconButton';
import { SiteFrame, SitePicker, useAiSite } from './AiSites';
import { Answer } from './Answer';
import { ResizeEdge } from './ResizeEdge';

const load = (): Promise<AiSettings> => window.webcrm.ai.settings();
const SUMMARY = 'Tóm tắt trang này';

function useChat(): AiChat {
  const [chat, setChat] = useState(EMPTY_CHAT);
  useEffect(() => {
    let received = false;
    const stop = window.webcrm.onAiChat((next) => { received = true; setChat(next); });
    void window.webcrm.ai.chat().then((first) => { if (!received) setChat(first); });
    return stop;
  }, []);
  return chat;
}

export function AiPanel() {
  const settings = useLibrary('ai', load);
  const chat = useChat();
  const state = useAiSite();
  const { width } = useAiWidth();
  const [tip, setTip] = useState(false);
  const choice = state?.choice ?? null;
  const site = choice === 'key' ? null : choice;
  const asking = choice === 'key' && !!settings?.ready;
  useEffect(() => {
    usePanelStore.setState({ wide: site !== null });
    return () => usePanelStore.setState({ wide: false });
  }, [site]);
  return (
    <aside aria-label="Trợ lý AI" style={{ width }} className="flex h-full shrink-0 text-slate-800 dark:text-slate-100">
      <ResizeEdge />
      {/* Trang AI nằm dưới giao diện khi có hộp thoại mở, nên chỗ của nó phải trong suốt. */}
      <div className={`flex min-w-0 flex-1 flex-col ${site ? '' : 'bg-slate-50 dark:bg-slate-900'}`}>
      <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50 p-2 dark:border-white/10 dark:bg-slate-900">
        {site || asking
          ? <IconButton icon={ArrowLeft} label="Chọn AI khác" onClick={() => void window.webcrm.aiSite.choose(null)} />
          : <Sparkles className="ml-1 size-4 shrink-0 text-blue-700 dark:text-blue-300" aria-hidden />}
        <h2 className="min-w-0 flex-1 truncate px-1 text-sm font-semibold">{site ? AI_SITE_INFO[site].name : 'Trợ lý AI'}</h2>
        {site && state?.loading && <span role="status" className="text-xs text-slate-600 dark:text-slate-300">Đang mở…</span>}
        {site && <IconButton icon={RotateCw} label="Tải lại trang AI" onClick={() => void window.webcrm.aiSite.command('reload')} />}
        {site && <IconButton icon={SquareArrowOutUpRight} label="Mở trong tab" onClick={() => void window.webcrm.aiSite.command('open-tab')} />}
        {asking && chat.messages.length > 0 && <IconButton icon={SquarePen} label="Cuộc trò chuyện mới" onClick={() => void window.webcrm.ai.clear()} />}
        {!site && <IconButton icon={Settings} label="Cài đặt trợ lý AI" onClick={() => showSettingsSection('ai')} />}
        <IconButton icon={X} label="Đóng trợ lý AI" onClick={() => showPanel(null)} />
      </div>
      {state && settings && (
        site ? <SiteFrame key={site} site={site} state={state} tip={tip} onCloseTip={() => setTip(false)} quote={chat.quote} />
          : asking ? <Conversation chat={chat} settings={settings} />
            : <SitePicker hasKey={settings.ready} onPick={() => setTip(true)} />
      )}
      </div>
    </aside>
  );
}

function Conversation({ chat, settings }: { chat: AiChat; settings: AiSettings }) {
  const tab = useActiveTab();
  const hasPage = !!tab && !tab.page && !tab.error;
  const [text, setText] = useState('');
  const [withPage, setWithPage] = useState(false);
  const [problem, setProblem] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const last = chat.messages.at(-1);

  useEffect(() => void input.current?.focus(), [chat.quote]);
  // Chromium mới trả về một Promise ở đây; React sẽ coi nó là hàm dọn dẹp và làm sập giao diện.
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [chat.messages.length, last?.text, chat.error]);

  const ask = (question: string, page: boolean): void => {
    if (chat.busy || !question.trim()) return;
    setProblem('');
    void window.webcrm.ai.ask(question, page)
      .then(() => { if (question === text) setText(''); })
      .catch((reason: unknown) => setProblem(errorText(reason)));
  };
  const submit = (): void => ask(text, withPage && hasPage);
  const onKey = (event: KeyboardEvent): void => {
    // Đang ghép chữ bằng bộ gõ thì Enter là để chốt chữ, chưa phải gửi.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };
  const error = problem || chat.error;
  return (
    <>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3" role="log" aria-label="Cuộc trò chuyện" aria-busy={chat.busy}>
        {chat.messages.length === 0 && (
          <p className="px-2 pt-6 text-center text-sm text-slate-600 dark:text-slate-300">Hỏi bất cứ điều gì, hoặc tóm tắt trang đang mở.</p>
        )}
        {chat.messages.map((m, i) => <Message key={i} message={m} waiting={chat.busy && i === chat.messages.length - 1} />)}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        <div ref={end} />
      </div>
      <div className="space-y-2 border-t border-slate-200 p-3 dark:border-white/10">
        {chat.quote && (
          <div className="flex items-start gap-1">
            <p className="line-clamp-3 min-w-0 flex-1 border-l-2 border-blue-600 pl-2 text-xs text-slate-600 dark:text-slate-300">{chat.quote}</p>
            <IconButton icon={X} label="Bỏ đoạn đã chọn" onClick={() => void window.webcrm.ai.dropQuote()} />
          </div>
        )}
        <button
          type="button" disabled={!hasPage || chat.busy} onClick={() => ask(SUMMARY, true)}
          className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[0.8125rem] hover:bg-slate-500/10 disabled:opacity-50 dark:border-slate-600"
        >
          <FileText className="size-4" aria-hidden />{SUMMARY}
        </button>
        <div className="flex items-end gap-1 rounded-xl border border-slate-300 bg-white p-1.5 focus-within:ring-2 focus-within:ring-blue-500 dark:border-slate-600 dark:bg-slate-800">
          <textarea
            ref={input} rows={2} value={text} maxLength={MAX_QUESTION} aria-label="Câu hỏi cho trợ lý AI"
            placeholder={chat.quote ? 'Hỏi về đoạn đã chọn' : 'Nhập câu hỏi'} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
            className="max-h-40 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-sm outline-none select-text field-sizing-content"
          />
          {chat.busy
            ? <IconButton icon={Square} label="Dừng trả lời" onClick={() => void window.webcrm.ai.stop()} />
            : <IconButton icon={ArrowUp} label="Gửi câu hỏi" disabled={!text.trim()} onClick={submit} />}
        </div>
        <label className={`flex items-center gap-2 text-xs ${hasPage ? '' : 'opacity-50'}`}>
          <input type="checkbox" checked={withPage && hasPage} disabled={!hasPage} onChange={(e) => setWithPage(e.target.checked)} />
          Gửi kèm nội dung trang đang mở
        </label>
        <p className="text-[0.6875rem] text-slate-600 dark:text-slate-400">
          Câu hỏi và trang bạn chọn được gửi tới {PROVIDER_INFO[settings.provider].owner}. AI có thể trả lời sai.
        </p>
      </div>
    </>
  );
}

function Message({ message, waiting }: { message: AiMessage; waiting: boolean }) {
  if (message.role === 'assistant') {
    return message.text ? <Answer text={message.text} /> : waiting ? <p role="status" className="animate-pulse text-sm text-slate-600 dark:text-slate-300">Đang nghĩ…</p> : null;
  }
  return (
    <div className="ml-6 rounded-xl bg-blue-600/10 px-3 py-2 text-sm break-words select-text dark:bg-blue-400/15">
      {message.quote && <p className="mb-1 line-clamp-3 border-l-2 border-blue-600 pl-2 text-xs opacity-80">{message.quote}</p>}
      <p className="whitespace-pre-wrap">{message.text}</p>
      {message.page && (
        <p className="mt-1 truncate text-xs opacity-80" title={message.page.title}>
          Kèm trang {message.page.host}{message.page.cut ? ' (trang dài, chỉ gửi phần đầu)' : ''}
        </p>
      )}
    </div>
  );
}
