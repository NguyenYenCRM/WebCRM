import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { MAX_ALLOWED, parseSites, readSite } from '../../../shared/safety';
import { setPreference, usePreference } from '../../stores/preferences';
import { IconButton } from '../browser/IconButton';
import { BUTTON, Card, Toggle } from './Controls';

export function SafetySettings() {
  return (
    <>
      <Card>
        <Toggle name="safety.danger" label="Cảnh báo và chặn trang nguy hiểm" note="Trang lừa đảo, giả mạo và chứa mã độc. File tải từ các trang này cũng bị chặn." />
        <Toggle name="safety.adult" label="Chặn trang khiêu dâm" />
        <Toggle name="safety.gambling" label="Chặn trang cờ bạc, cá cược" />
      </Card>
      <Card title="Trang luôn được mở" note="Thêm vào đây khi một trang tốt bị chặn nhầm. Các trang con của nó cũng được mở."><SiteList name="safety.allowed" label="Tên trang luôn được mở" /></Card>
      <p className="px-1 text-xs text-slate-600 dark:text-slate-400">
        WebCRM tra danh sách ngay trên máy, không gửi địa chỉ bạn mở đi đâu. Danh sách tự cập nhật, nhưng trang mới lập có thể chưa có trong đó.
      </p>
    </>
  );
}

/** Danh sách website do người dùng tự thêm, dùng chung cho chặn trang xấu và chặn quảng cáo. */
export function SiteList({ name, label }: { name: 'safety.allowed' | 'ads.allowed'; label: string }) {
  const sites = parseSites(usePreference(name));
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const save = (list: string[]): void => void setPreference(name, list.join('\n'));
  const add = (): void => {
    const site = readSite(text);
    if (!site) return setProblem('Hãy nhập tên trang, ví dụ tentrang.vn');
    if (sites.length >= MAX_ALLOWED) return setProblem(`Chỉ lưu được ${MAX_ALLOWED} trang. Hãy xóa bớt trang cũ.`);
    save([...sites, site]);
    setText('');
    setProblem('');
  };
  return (
    <>
      <form className="flex items-center gap-2 py-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input
          aria-label={label} value={text} placeholder="tentrang.vn" spellCheck={false} onChange={(e) => setText(e.target.value)}
          className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-600 dark:bg-slate-900"
        />
        <button type="submit" className={BUTTON}>Thêm</button>
      </form>
      {problem && <p role="alert" className="py-2 text-sm text-red-700 dark:text-red-300">{problem}</p>}
      {sites.length > 0 && (
        <ul className="max-h-80 overflow-y-auto py-2">
          {sites.map((site) => (
            <li key={site} className="flex h-10 items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-sm">{site}</span>
              <IconButton icon={Trash2} label={`Bỏ ${site}`} onClick={() => save(sites.filter((s) => s !== site))} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
