import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { languageName, parseLanguages, TARGETS } from '../../../shared/translate';
import { setPreference, usePreference } from '../../stores/preferences';
import { formatBytes } from '../../utils/format';
import { IconButton } from '../browser/IconButton';
import { BUTTON, Card, Choice, Row } from './Controls';

export function TranslateSettings() {
  return (
    <Card title="Dịch trang web" note="WebCRM dịch ngay trên máy bằng bộ dịch mã nguồn mở của Firefox, không gửi nội dung trang đi đâu. Mỗi ngôn ngữ được tải một lần khi dùng tới.">
      <Choice name="translate.mode" label="Khi mở trang tiếng nước ngoài" options={[['ask', 'Hỏi trước khi dịch'], ['auto', 'Tự động dịch'], ['off', 'Chỉ dịch khi tôi bấm nút']]} />
      <Choice name="translate.target" label="Dịch sang" note="Các tab đang mở cần tải lại." options={TARGETS.map((l) => [l, languageName(l)] as const)} />
      <Languages name="translate.always" label="Luôn dịch" />
      <Languages name="translate.never" label="Không hỏi dịch" />
      <Installed />
    </Card>
  );
}

function Languages({ name, label }: { name: 'translate.always' | 'translate.never'; label: string }) {
  const list = parseLanguages(usePreference(name));
  if (!list.length) return null;
  return (
    <Row label={label}>
      <ul className="flex flex-wrap justify-end gap-2">
        {list.map((l) => (
          <li key={l} className="flex items-center rounded-lg bg-slate-500/10 pl-3 text-sm">
            {languageName(l)}
            <IconButton icon={Trash2} label={`Bỏ ${languageName(l)} khỏi mục ${label}`} onClick={() => void setPreference(name, list.filter((x) => x !== l).join(','))} />
          </li>
        ))}
      </ul>
    </Row>
  );
}

function Installed() {
  const [bytes, setBytes] = useState(0);
  const { translation } = window.webcrm;
  useEffect(() => void translation.installed().then(setBytes), [translation]);
  return (
    <Row label="Bộ ngôn ngữ đã tải" note={bytes ? `Đang dùng ${formatBytes(bytes)}. Xóa rồi thì lần dịch sau sẽ tải lại.` : 'Chưa tải bộ nào.'}>
      <button type="button" disabled={!bytes} className={`${BUTTON} disabled:opacity-50`} onClick={() => void translation.clearInstalled().then(() => translation.installed()).then(setBytes)}>Xóa</button>
    </Row>
  );
}
