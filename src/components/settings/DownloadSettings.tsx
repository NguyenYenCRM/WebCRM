import { useCallback } from 'react';
import { useLibrary } from '../../hooks/useLibrary';
import { BUTTON, Card, Row, Switch, Toggle } from './Controls';

export function DownloadSettings() {
  const load = useCallback(() => window.webcrm.downloads.list(''), []);
  const data = useLibrary('downloads', load);
  const { downloads } = window.webcrm;
  if (!data) return null;
  return (
    <Card>
      <Row label="Thư mục lưu file" note={data.directory}>
        <button type="button" className={BUTTON} onClick={() => void downloads.chooseDirectory()}>Đổi thư mục…</button>
      </Row>
      <Row label="Hỏi chỗ lưu trước mỗi lần tải" htmlFor="ask-save">
        <Switch id="ask-save" checked={data.askBeforeSave} onChange={(on) => void downloads.setAsk(on)} />
      </Row>
      <Toggle name="downloads.showNotification" label="Báo khi tải xong" />
    </Card>
  );
}
