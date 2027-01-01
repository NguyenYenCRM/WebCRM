import { ArrowUp, FileText, Settings as Cog, Square, SquarePen } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MAX_QUESTION, PROVIDER_INFO, type AiMessage, type AiProvider, type AiSettings } from '../../../shared/ai';
import { AI_SITE_INFO, AI_SITES, GOOGLE_NOTE } from '../../../shared/ai-sites';
import { parseAnswer, type AnswerPart } from '../../../shared/answer';
import { PasswordField, textOf } from './AccountPanel';
import { PHONE_PROVIDERS } from './ai';
import { IconButton } from './Bars';
import { isWeb } from './model';
import { Screen, show } from './Panels';
import { activeTab, ai, askAi, notify, openTab, useStore } from './store';

const SUMMARY = 'Tóm tắt trang này';

export function AiPanel() {
  const { ai: settings, chat } = useStore();
  return (
    <Screen title="Trợ lý AI" actions={<>
      {chat.messages.length > 0 && <IconButton label="Cuộc trò chuyện mới" onClick={() => ai.chat.clear()}><SquarePen /></IconButton>}
      <IconButton label="Cài đặt trợ lý AI" onClick={() => show('ai-settings')}><Cog /></IconButton>
    </>}>
      {settings?.ready ? <Conversation settings={settings} /> : (
        <div className="form">
          <p><b>Hỏi đáp và tóm tắt trang đang mở</b></p>
          <p className="muted">Mở trang chính thức của AI trong một tab rồi đăng nhập bằng tài khoản của bạn, không cần khóa.</p>
          {AI_SITES.map((site) => (
            <button key={site} type="button" className="row" aria-label={`Mở ${AI_SITE_INFO[site].name}`} onClick={() => openTab(AI_SITE_INFO[site].url)}>
              <span className="row-text"><b>{AI_SITE_INFO[site].name}</b><small>{AI_SITE_INFO[site].owner}</small></span>
            </button>
          ))}
          <p className="muted">{GOOGLE_NOTE.split('.')[0]}; khi đó hãy đăng nhập bằng email, Microsoft hoặc Apple.</p>
          <p className="muted">Muốn hỏi và tóm tắt ngay trong WebCRM thì nhập khóa của bạn. Google Gemini có mức miễn phí.</p>
          <button type="button" className="primary" onClick={() => show('ai-settings')}>Chọn dịch vụ AI</button>
        </div>
      )}
    </Screen>
  );
}

function Conversation({ settings }: { settings: AiSettings }) {
  const s = useStore();
  const { chat } = s;
  const tab = activeTab(s);
  const hasPage = !!tab?.live && isWeb(tab.url) && !tab.error;
  const [text, setText] = useState('');
  const [withPage, setWithPage] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const last = chat.messages.at(-1);
  // Một số trình duyệt trả về Promise ở đây; React sẽ coi nó là hàm dọn dẹp và làm sập giao diện.
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [chat.messages.length, last?.text, chat.error]);
  const ask = (question: string, page: boolean): void => {
    if (chat.busy || !question.trim()) return;
    askAi(question.trim(), page);
    setText('');
  };
  return (
    <div className="chat">
      <div className="chat-log" role="log" aria-label="Cuộc trò chuyện" aria-busy={chat.busy}>
        {chat.messages.length === 0 && <p className="empty muted">Hỏi bất cứ điều gì, hoặc tóm tắt trang đang mở.</p>}
        {chat.messages.map((m, i) => <Message key={i} message={m} waiting={chat.busy && i === chat.messages.length - 1} />)}
        {chat.error && <p role="alert" className="danger">{chat.error}</p>}
        <div ref={end} />
      </div>
      <form className="chat-ask" onSubmit={(e) => { e.preventDefault(); ask(text, withPage && hasPage); }}>
        <button type="button" className="chip" disabled={!hasPage || chat.busy} onClick={() => ask(SUMMARY, true)}><FileText size={17} aria-hidden />{SUMMARY}</button>
        <div className="chat-box">
          <textarea rows={2} value={text} maxLength={MAX_QUESTION} aria-label="Câu hỏi cho trợ lý AI" placeholder="Nhập câu hỏi" onChange={(e) => setText(e.target.value)} />
          {chat.busy
            ? <IconButton label="Dừng trả lời" onClick={() => ai.chat.stop()}><Square /></IconButton>
            : <button type="submit" className="icon-button" aria-label="Gửi câu hỏi" disabled={!text.trim()}><ArrowUp /></button>}
        </div>
        <label className={hasPage ? 'check' : 'check muted'}><input type="checkbox" checked={withPage && hasPage} disabled={!hasPage} onChange={(e) => setWithPage(e.target.checked)} />Gửi kèm nội dung trang đang mở</label>
        <small>Câu hỏi và trang bạn chọn được gửi tới {PROVIDER_INFO[settings.provider].owner}. AI có thể trả lời sai.</small>
      </form>
    </div>
  );
}

function Message({ message, waiting }: { message: AiMessage; waiting: boolean }) {
  if (message.role === 'assistant') return message.text ? <Answer text={message.text} /> : waiting ? <p role="status" className="muted">Đang nghĩ…</p> : null;
  return (
    <div className="question">
      <p>{message.text}</p>
      {message.page && <small>Kèm trang {message.page.host}{message.page.cut ? ' (trang dài, chỉ gửi phần đầu)' : ''}</small>}
    </div>
  );
}

/** Cố ý không nạp hình và không tạo liên kết: một trang web có thể gài lời để AI đưa dữ liệu vào địa chỉ của chúng. */
const Answer = ({ text }: { text: string }) => (
  <div className="answer">
    {parseAnswer(text).map((block, i) => {
      if (block.kind === 'code') return <pre key={i}>{block.text}</pre>;
      if (block.kind === 'item') return <p key={i} className="item" style={{ paddingLeft: `${block.depth}rem` }}><span>{block.mark}</span><span><Parts parts={block.parts} /></span></p>;
      return <p key={i}>{block.kind === 'heading' ? <b><Parts parts={block.parts} /></b> : <Parts parts={block.parts} />}</p>;
    })}
  </div>
);
const Parts = ({ parts }: { parts: AnswerPart[] }) => parts.map(({ text, style }, i) => (style === 'bold' ? <b key={i}>{text}</b> : style === 'code' ? <code key={i}>{text}</code> : text));

export function AiSettingsPanel() {
  const state = useStore((s) => s.ai);
  if (!state) return null;
  const info = PROVIDER_INFO[state.provider];
  const save = (work: Promise<void>): void => void work.catch((error: unknown) => notify(textOf(error)));
  return (
    <Screen title="Cài đặt trợ lý AI" back="ai">
      <div className="card settings">
        <label className="setting"><span>Dịch vụ AI</span>
          <select aria-label="Dịch vụ AI" value={state.provider} onChange={(e) => save(ai.setProvider(e.target.value as AiProvider))}>{PHONE_PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_INFO[p].name}</option>)}</select></label>
        <p className="setting muted">{info.cost}</p>
        <p className="setting muted">{info.privacy}</p>
      </div>
      {state.ready ? (
        <>
          <h2 className="group">Khóa API của bạn</h2>
          <div className="card settings">
            <div className="setting"><span>Đã có khóa<small>Khóa được mã hóa và chỉ nằm trên máy này.</small></span><button type="button" className="text-button danger" onClick={() => save(ai.removeKey())}>Xóa khóa</button></div>
            <Model key={state.provider} state={state} />
          </div>
        </>
      ) : <Key key={state.provider} owner={info.owner} page={info.keyPage!} />}
      <p className="muted note">WebCRM chỉ gửi nội dung trang khi bạn bấm Tóm tắt trang này hoặc đánh dấu Gửi kèm nội dung trang. Cuộc trò chuyện không được lưu xuống máy.</p>
    </Screen>
  );
}

function Key({ owner, page }: { owner: string; page: string }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    setBusy(true);
    setError('');
    void ai.saveKey(key).then(() => { notify('Đã lưu khóa.'); show('ai'); }, (reason: unknown) => setError(textOf(reason))).finally(() => setBusy(false));
  };
  return (
    <form className="form" onSubmit={submit}>
      <p>Đăng nhập trang của {owner}, tạo khóa rồi chép về đây.</p>
      <button type="button" onClick={() => openTab(page, { private: false })}>Lấy khóa</button>
      <PasswordField label="Khóa API" value={key} onChange={setKey} autoComplete="off" maxLength={1000} required />
      {error && <p className="danger" role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Đang thử khóa…' : 'Lưu khóa'}</button>
    </form>
  );
}

function Model({ state }: { state: AiSettings }) {
  const [list, setList] = useState<string[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void ai.models().then((models) => { if (current) setList(models); }, (reason: unknown) => { if (current) setError(textOf(reason)); });
    return () => { current = false; };
  }, []);
  const models = [...new Set([...(state.model ? [state.model] : []), ...list])];
  return (
    <label className="setting"><span>Mô hình<small>{error || 'Mô hình lớn trả lời kỹ hơn nhưng chậm và tốn hơn.'}</small></span>
      <select aria-label="Mô hình" value={state.model} onChange={(e) => void ai.setModel(e.target.value).catch((reason: unknown) => notify(textOf(reason)))}>{models.map((m) => <option key={m}>{m}</option>)}</select></label>
  );
}
