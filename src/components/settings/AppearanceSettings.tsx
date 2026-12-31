import { ACCENTS, type Preferences } from '../../../shared/settings';
import { setPreference, usePreference } from '../../stores/preferences';
import { Card, Choice, Row, Toggle } from './Controls';

const COLORS: Record<Preferences['appearance.accent'], [string, string]> = {
  blue: ['Xanh dương', 'bg-blue-default'], teal: ['Xanh ngọc', 'bg-teal-700'], green: ['Xanh lá', 'bg-green-700'],
  violet: ['Tím', 'bg-violet-600'], rose: ['Hồng đỏ', 'bg-rose-600'], amber: ['Hổ phách', 'bg-amber-700']
};

export function AppearanceSettings() {
  const accent = usePreference('appearance.accent');
  return (
    <>
      <Card>
        <Choice name="appearance.theme" label="Sáng hay tối" note="Website có hỗ trợ cũng đổi theo. Cửa sổ riêng tư luôn tối." options={[
          ['system', 'Theo hệ điều hành'], ['light', 'Sáng'], ['dark', 'Tối']
        ]} />
        <Row label="Màu nhấn">
          <div role="radiogroup" aria-label="Màu nhấn" className="flex gap-2">
            {ACCENTS.map((id) => (
              <button key={id} type="button" role="radio" aria-checked={id === accent} aria-label={COLORS[id][0]} title={COLORS[id][0]} onClick={() => void setPreference('appearance.accent', id)} className={`size-8 rounded-full ring-offset-2 ring-offset-white dark:ring-offset-slate-800 ${COLORS[id][1]} ${id === accent ? 'ring-2 ring-slate-600 dark:ring-slate-200' : ''}`} />
            ))}
          </div>
        </Row>
        <Choice name="appearance.scale" label="Cỡ giao diện" note="Chỉ đổi khung trình duyệt. Muốn phóng to website, dùng Ctrl và phím cộng (Mac: Cmd)." options={[
          ['90', 'Nhỏ (90%)'], ['100', 'Bình thường (100%)'], ['110', 'Lớn (110%)'], ['125', 'Rất lớn (125%)']
        ]} />
      </Card>
      <Card>
        <Toggle name="bookmarks.showBar" label="Hiện thanh dấu trang" />
        <Toggle name="sidebar.show" label="Hiện thanh bên" note="Lối vào nhanh tới dấu trang, lịch sử, tải xuống, hồ sơ và cài đặt." />
      </Card>
    </>
  );
}
