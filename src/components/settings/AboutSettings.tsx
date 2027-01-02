import type { UpdateState, UpdateWay } from '../../../shared/update-api';
import { author, version } from '../../../package.json';
import { useBrowserStore } from '../../stores/browser-store';
import { BUTTON, Card, Row, Toggle } from './Controls';

const PRIMARY = 'shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60';

const BUTTONS: Record<UpdateWay, string> = { self: 'Mở lại để cập nhật', password: 'Cài ngay', manual: 'Mở thư mục chứa file' };
const WAITING = {
  self: 'Bản mới tự cài rồi mở lên khi bạn đóng WebCRM. Muốn dùng ngay thì bấm nút bên cạnh, các tab sẽ được mở lại.',
  password: 'Ubuntu sẽ hỏi mật khẩu của máy, sau đó WebCRM tự cài và mở lại cùng các tab.'
};
const BY_HAND = {
  win32: 'WebCRM không tự cài được trên máy này. Thoát WebCRM rồi mở file vừa tải trong thư mục Tải xuống.',
  darwin: 'WebCRM không tự thay được ứng dụng ở chỗ đang đặt. Thoát WebCRM, giải nén file vừa tải, rồi kéo WebCRM vào thư mục Ứng dụng và chọn Thay thế.',
  linux: 'WebCRM không tự cài được trên máy này. Mở Terminal trong thư mục Tải xuống và chạy lệnh:'
};

export function AboutSettings() {
  const update = useBrowserStore((s) => s.update);
  return (
    <>
      <Card>
        <Row label="WebCRM" note="Trình duyệt web cá nhân"><span className="text-sm">Phiên bản {version}</span></Row>
        <Row label="Tác giả"><span className="text-sm select-text">{author}</span></Row>
      </Card>
      {update.status === 'off' ? (
        <Card title="Cập nhật"><p className="py-3 text-sm">Bản này chưa gắn với kho GitHub nào nên không tự tìm được bản mới.</p></Card>
      ) : (
        <Card title="Cập nhật">
          <UpdateRow />
          <Toggle name="general.checkUpdates" label="Tự cập nhật" note={`Mỗi giờ hỏi GitHub một lần và tự tải bản mới. ${window.webcrm.platform === 'linux' ? 'Ubuntu chỉ cài sau khi bạn bấm và nhập mật khẩu của máy.' : 'Bản mới được cài rồi mở lên khi bạn đóng WebCRM, không bao giờ đóng ứng dụng lúc bạn đang dùng.'}`} />
        </Card>
      )}
    </>
  );
}

function UpdateRow() {
  const { status, version: next, notes, progress, way, file, error } = useBrowserStore((s) => s.update);
  const { check, download, open } = window.webcrm.updates;
  const labels = {
    off: '', idle: 'Chưa kiểm tra bản mới', checking: 'Đang kiểm tra…', current: 'Bạn đang dùng bản mới nhất',
    available: `Có bản mới ${next}`, downloading: `Đang tải bản ${next}: ${Math.round(progress * 100)}%`,
    ready: `Đã tải xong bản ${next}`, installing: `Đang cài bản ${next}…`, error: 'Chưa cập nhật được'
  } satisfies Record<UpdateState['status'], string>;
  const platform = window.webcrm.platform;
  return (
    <div role="status">
      <Row label={labels[status]}>
        {status === 'available' && <button type="button" className={PRIMARY} onClick={() => void download()}>Tải bản mới</button>}
        {status === 'ready' && way && <button type="button" className={PRIMARY} onClick={() => void open()}>{BUTTONS[way]}</button>}
        {['idle', 'checking', 'current', 'error'].includes(status) && (
          <button type="button" className={BUTTON} disabled={status === 'checking'} onClick={() => void check()}>Kiểm tra ngay</button>
        )}
      </Row>
      {status === 'downloading' && <progress aria-label="Tiến độ tải" value={progress} className="mb-3 h-1.5 w-full" />}
      {error && <p role="alert" className="pb-3 text-sm text-red-700 dark:text-red-400">{error}</p>}
      {status === 'ready' && way && (
        <p className="pb-3 text-sm text-slate-600 select-text dark:text-slate-300">
          {way === 'manual' ? BY_HAND[platform] : WAITING[way]}{way === 'manual' && platform === 'linux' && file && <code className="mt-1 block">sudo apt install "./{file}"</code>}
        </p>
      )}
      {notes && ['available', 'downloading', 'ready', 'installing'].includes(status) && (
        <p className="max-h-48 overflow-y-auto pb-3 text-sm whitespace-pre-wrap text-slate-600 select-text dark:text-slate-300">{notes}</p>
      )}
    </div>
  );
}
