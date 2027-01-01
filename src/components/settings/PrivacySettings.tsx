import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SiteData } from '../../../shared/settings';
import { useBrowserStore } from '../../stores/browser-store';
import { openDialog, useDialogStore } from '../../stores/dialog-store';
import { IconButton } from '../browser/IconButton';
import { SitePermissions } from '../privacy/SitePermissions';
import { BUTTON, Card, Choice, Row, Toggle } from './Controls';

const GENERAL = [['ask', 'Hỏi tôi mỗi khi cần'], ['deny', 'Luôn chặn']] as const;
const DNS = [['auto', 'Tự động khi trang bị chặn'], ['always', 'Luôn dùng'], ['off', 'Tắt']] as const;

export function PrivacySettings() {
  // Hộp thoại xóa dữ liệu vừa đóng thì danh sách bên dưới có thể đã khác.
  const dialog = useDialogStore((s) => s.dialog);
  return (
    <>
      <Card>
        <Row label="Xóa dữ liệu duyệt web" note="Lịch sử, danh sách tải xuống, cookie, bộ nhớ đệm và quyền của website.">
          <button type="button" className={BUTTON} onClick={() => openDialog('open-clear-data')}>Chọn và xóa…</button>
        </Row>
        <Toggle name="privacy.blockPopups" label="Chặn cửa sổ bật lên" note="Cửa sổ mở ra khi bạn bấm vào trang vẫn hoạt động." />
        <Toggle name="privacy.doNotTrack" label="Yêu cầu website không theo dõi" note="Gửi kèm tín hiệu Do Not Track và Global Privacy Control. Website có thể không làm theo." />
      </Card>
      <Card title="Mở trang bị mạng chặn">
        <Choice
          name="privacy.secureDns"
          label="DNS bảo mật"
          note="Vượt được kiểu chặn bằng DNS. Khi dùng, tên trang được hỏi qua Cloudflare hoặc Google thay vì nhà mạng. Tính năng Chặn trang xấu vẫn hoạt động."
          options={DNS}
        />
      </Card>
      <Card title="Khi website xin quyền" note="Lựa chọn riêng cho từng website bên dưới được ưu tiên hơn.">
        <Choice name="privacy.camera" label="Camera" options={GENERAL} />
        <Choice name="privacy.microphone" label="Micrô" options={GENERAL} />
        <Choice name="privacy.geolocation" label="Vị trí" options={GENERAL} />
        <Choice name="privacy.notifications" label="Thông báo" options={GENERAL} />
      </Card>
      <Card title="Quyền của từng website"><SitePermissions key={`p${dialog}`} /></Card>
      <Card title="Cookie và dữ liệu website"><Sites key={`s${dialog}`} /></Card>
    </>
  );
}

function Sites() {
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  const [sites, setSites] = useState<SiteData[] | null>(null);
  const refresh = (): Promise<void> => window.webcrm.sites.list().then(setSites);
  useEffect(() => void refresh(), []);
  if (!sites) return null;
  if (sites.length === 0) return <p className="py-4 text-sm text-slate-600 dark:text-slate-400">Chưa có website nào lưu cookie{isPrivate ? ' trong phiên riêng tư này' : ''}.</p>;
  return (
    <ul className="max-h-80 overflow-y-auto py-2">
      {sites.map(({ site, cookies }) => (
        <li key={site} className="flex h-10 items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-sm">{site}</span>
          <span className="text-xs text-slate-600 tabular-nums dark:text-slate-400">{cookies} cookie</span>
          <IconButton icon={Trash2} label={`Xóa dữ liệu của ${site}`} onClick={() => void window.webcrm.sites.remove(site).then(refresh)} />
        </li>
      ))}
    </ul>
  );
}
