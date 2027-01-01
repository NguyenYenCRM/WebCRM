import { useEffect, useId, useState, type FormEvent } from 'react';
import { AI_PROVIDERS, PROVIDER_INFO, type AiProvider, type AiSettings as State } from '../../../shared/ai';
import { useLibrary } from '../../hooks/useLibrary';
import { errorText } from '../../utils/errors';
import { PRIMARY } from '../sidebar/PanelParts';
import { BUTTON, Card, Row, SELECT, Toggle } from './Controls';

const load = (): Promise<State> => window.webcrm.ai.settings();
const NOTE = 'py-2 text-sm text-slate-600 dark:text-slate-300';

export function AiSettings() {
  const state = useLibrary('ai', load);
  const id = useId();
  if (!state) return null;
  if (!state.editable) return <Card><p className={NOTE}>Hãy đổi mục này ở cửa sổ thường.</p></Card>;
  const info = PROVIDER_INFO[state.provider];
  return (
    <>
      <Card>
        <Toggle name="ai.button" label="Hiện nút Trợ lý AI cạnh thanh địa chỉ" note="Trợ lý vẫn mở được bằng Ctrl/Cmd+Shift+Y hoặc từ menu WebCRM." />
        <p className={NOTE}>Không bắt buộc phải có khóa: mở Trợ lý AI, chọn ChatGPT, Claude, Copilot hoặc Gemini rồi đăng nhập bằng tài khoản của bạn. Phần dưới dành cho người muốn hỏi bằng khóa API.</p>
        <Row label="Dịch vụ AI dùng khóa" htmlFor={id} note="Đổi dịch vụ thì cuộc trò chuyện bắt đầu lại.">
          <select id={id} className={SELECT} value={state.provider} onChange={(e) => void window.webcrm.ai.setProvider(e.target.value as AiProvider)}>
            {AI_PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_INFO[p].name}</option>)}
          </select>
        </Row>
        <p className={NOTE}>{info.cost}</p>
        <p className={NOTE}>{info.privacy}</p>
      </Card>
      <Connection key={state.provider} state={state} />
      <p className="px-1 text-xs text-slate-600 dark:text-slate-400">
        WebCRM chỉ gửi nội dung trang khi bạn bấm Tóm tắt trang này, đánh dấu Gửi kèm nội dung trang, hoặc hỏi về đoạn đã chọn. Cuộc trò chuyện không được lưu xuống máy.
      </p>
    </>
  );
}

function Connection({ state }: { state: State }) {
  const info = PROVIDER_INFO[state.provider];
  const local = state.provider === 'local';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  const openPage = <button type="button" className={BUTTON} onClick={() => void window.webcrm.navigate(info.keyPage!, true)}>{local ? 'Tải Ollama' : 'Lấy khóa'}</button>;
  const save = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    setBusy(true);
    setError('');
    void window.webcrm.ai.saveKey(String(new FormData(event.currentTarget).get('key')))
      .catch((reason: unknown) => setError(errorText(reason)))
      .finally(() => setBusy(false));
  };
  return (
    <Card title={local ? 'Kết nối' : 'Khóa API của bạn'}>
      {local && <Row label="Ollama" note="Cài Ollama, tải một mô hình rồi chọn mô hình ở dưới.">{openPage}</Row>}
      {!local && state.ready && (
        <Row label="Đã có khóa" note={state.remembers ? 'Khóa được mã hóa và chỉ nằm trên máy này.' : 'Máy này không có nơi cất khóa an toàn, nên bạn phải nhập lại sau khi tắt WebCRM.'}>
          <button type="button" className={BUTTON} onClick={() => void window.webcrm.ai.removeKey()}>Xóa khóa</button>
        </Row>
      )}
      {!local && !state.ready && (
        <>
          <Row label="Chưa có khóa?" note={`Đăng nhập trang của ${info.owner}, tạo khóa rồi chép về đây.`}>{openPage}</Row>
          <form className="flex items-end gap-2 py-3" onSubmit={save}>
            <div className="min-w-0 flex-1">
              <label htmlFor={id} className="text-sm">Khóa API</label>
              <input id={id} name="key" type="password" required autoComplete="off" spellCheck={false} maxLength={1000}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-600 dark:bg-slate-900" />
            </div>
            <button type="submit" className={`${PRIMARY} h-9 shrink-0 disabled:opacity-60`} disabled={busy}>{busy ? 'Đang thử khóa…' : 'Lưu khóa'}</button>
          </form>
          {error && <p role="alert" className="py-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
        </>
      )}
      {state.ready && <Model state={state} />}
    </Card>
  );
}

function Model({ state }: { state: State }) {
  const [list, setList] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const id = useId();
  useEffect(() => {
    let current = true;
    setError('');
    void window.webcrm.ai.models()
      .then((models) => { if (current) setList(models); })
      .catch((reason: unknown) => { if (current) setError(errorText(reason)); });
    return () => { current = false; };
  }, [tries]);
  const models = [...new Set([...(state.model ? [state.model] : []), ...(list ?? [])])];
  return (
    <>
      <Row label="Mô hình" htmlFor={id} note={list?.length === 0 ? 'Chưa có mô hình nào.' : 'Mô hình lớn trả lời kỹ hơn nhưng chậm và tốn hơn.'}>
        <select id={id} className={SELECT} value={state.model} disabled={models.length === 0} onChange={(e) => void window.webcrm.ai.setModel(e.target.value)}>
          {!state.model && <option value="" disabled>{list?.[0] ? `Tự chọn (${list[0]})` : 'Chưa có'}</option>}
          {models.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </Row>
      {error && (
        <div className="flex items-center gap-3 py-2">
          <p role="alert" className="min-w-0 flex-1 text-sm text-red-700 dark:text-red-300">{error}</p>
          <button type="button" className={BUTTON} onClick={() => setTries(tries + 1)}>Thử lại</button>
        </div>
      )}
    </>
  );
}
