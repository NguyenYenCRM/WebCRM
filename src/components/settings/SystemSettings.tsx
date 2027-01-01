import { useEffect, useId, useState } from 'react';
import type { ImportSource } from '../../../shared/tools';
import { errorText } from '../../utils/errors';
import { BackupSettings } from './BackupSettings';
import { BUTTON, Card, Choice, Row, SELECT, Switch } from './Controls';

export function SystemSettings() {
  return (
    <>
      <Card title="Hiệu năng">
        <Choice name="tools.sleepTabs" label="Cho tab lâu không xem đi ngủ" note="Tab ngủ không tốn bộ nhớ và tự tải lại khi bạn mở. Tab ghim, tab đang phát tiếng, tab bạn đã gõ chữ và trang được dùng camera hay micrô không bao giờ ngủ." options={[
          ['0', 'Không bao giờ'], ['15', 'Sau 15 phút'], ['30', 'Sau 30 phút'], ['60', 'Sau 1 giờ'], ['120', 'Sau 2 giờ'], ['360', 'Sau 6 giờ']
        ]} />
        <Acceleration />
      </Card>
      <BackupSettings />
      <Card title="Cài đặt">
        <Row label="Đặt lại cài đặt" note="Đưa mọi lựa chọn trong Cài đặt về như lúc mới cài. Không xóa dấu trang, lịch sử và thông tin đã lưu.">
          <button type="button" className={BUTTON} onClick={() => void window.webcrm.tools.resetSettings()}>Đặt lại…</button>
        </Row>
      </Card>
    </>
  );
}

function Acceleration() {
  const id = useId();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => void window.webcrm.tools.acceleration().then(setOn), []);
  return (
    <Row label="Tăng tốc đồ họa bằng phần cứng" note="Tắt nếu hình bị nháy, video bị đen hoặc chữ bị vỡ. Có hiệu lực khi mở lại WebCRM." htmlFor={id}>
      {on !== null && <Switch id={id} checked={on} onChange={(next) => void window.webcrm.tools.setAcceleration(next).then(() => setOn(next))} />}
    </Row>
  );
}

export function DefaultBrowser() {
  const [state, setState] = useState<boolean | null>(null);
  const [message, setMessage] = useState('');
  const check = (): void => void window.webcrm.tools.isDefaultBrowser().then(setState);
  useEffect(() => {
    check();
    // Người dùng chọn trong cửa sổ của hệ điều hành rồi quay lại.
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, []);
  const choose = async (): Promise<void> => {
    try {
      await window.webcrm.tools.makeDefaultBrowser();
      setMessage(window.webcrm.platform === 'win32' ? 'Chọn WebCRM trong cửa sổ Cài đặt của Windows vừa mở.' : '');
    } catch (reason) {
      setMessage(errorText(reason));
    }
    check();
  };
  return (
    <Row label="Trình duyệt mặc định" note={state ? 'Liên kết từ ứng dụng khác đang được mở bằng WebCRM.' : message || 'Mở liên kết từ email, tin nhắn và ứng dụng khác bằng WebCRM.'}>
      {state ? <span className="shrink-0 text-sm text-green-700 dark:text-green-400">Đang là mặc định</span> : <button type="button" className={BUTTON} onClick={() => void choose()}>Đặt làm mặc định</button>}
    </Row>
  );
}

export function ImportBookmarks({ note }: { note?: string }) {
  const [sources, setSources] = useState<ImportSource[]>([]);
  const [chosen, setChosen] = useState('');
  const [result, setResult] = useState('');
  useEffect(() => void window.webcrm.tools.importSources().then((list) => {
    setSources(list);
    setChosen(list[0]?.id ?? '');
  }), []);
  const run = (work: Promise<string | null>): void => void work.then((text) => text && setResult(text), (reason: unknown) => setResult(errorText(reason)));
  return (
    <Card title="Chuyển từ trình duyệt khác" {...(note ? { note } : {})}>
      {sources.length > 0 && (
        <Row label="Lấy dấu trang" note={result || 'Mục đã có sẵn không bị nhập trùng.'}>
          <span className="flex shrink-0 gap-2">
            <select aria-label="Trình duyệt" value={chosen} onChange={(e) => setChosen(e.target.value)} className={SELECT}>{sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
            <button type="button" className={BUTTON} onClick={() => run(window.webcrm.tools.importFrom(chosen))}>Nhập</button>
          </span>
        </Row>
      )}
      <Row label="Nhập từ file HTML" note={(sources.length === 0 && result) || 'Dùng cho Safari, Firefox hoặc máy khác: xuất dấu trang ra file HTML ở đó trước.'}>
        <button type="button" className={BUTTON} onClick={() => run(window.webcrm.bookmarks.importHtml())}>Chọn file…</button>
      </Row>
    </Card>
  );
}
