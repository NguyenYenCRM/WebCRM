import { useState } from 'react';
import { errorText } from '../../utils/errors';
import { BUTTON, Card, Row } from './Controls';

const { backup, bookmarks } = window.webcrm;

const ROWS = [
  { label: 'Sao lưu', note: 'Lưu dấu trang, lịch sử, cài đặt và thông tin điền sẵn của mọi hồ sơ vào một file. Không gồm đăng nhập website. Khóa AI và mật khẩu đã lưu chỉ mở lại được trên chính máy này.', button: 'Sao lưu…', run: backup.save },
  { label: 'Khôi phục', note: 'Đưa dữ liệu trong một bản sao lưu trở lại. WebCRM tự đóng và mở lại.', button: 'Chọn bản sao lưu…', run: backup.restore },
  { label: 'Xuất dấu trang', note: 'Ra file HTML mà mọi trình duyệt đều nhập được.', button: 'Xuất…', run: bookmarks.exportHtml },
  { label: 'Xuất lịch sử', note: 'Ra file CSV, mở được bằng Excel.', button: 'Xuất…', run: backup.exportHistory }
];

export function BackupSettings() {
  const [result, setResult] = useState<{ row: string; text: string } | null>(null);
  const run = async (row: string, work: () => Promise<string | null>): Promise<void> => {
    const text = await work().catch(errorText);
    setResult(text ? { row, text } : null);
  };
  return (
    <Card title="Sao lưu và xuất dữ liệu">
      {ROWS.map(({ label, note, button, run: work }) => (
        <Row key={label} label={label} note={result?.row === label ? result.text : note}>
          <button type="button" className={BUTTON} aria-label={`${label}: ${button}`} onClick={() => void run(label, work)}>{button}</button>
        </Row>
      ))}
    </Card>
  );
}
