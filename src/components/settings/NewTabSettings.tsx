import { useState, type ChangeEvent } from 'react';
import { SOURCE_NAMES } from '../../../electron/main/news-sources';
import { BACKGROUNDS } from '../../../shared/settings';
import { setPreference, usePreference } from '../../stores/preferences';
import { errorText } from '../../utils/errors';
import { BACKGROUND_STYLES, compressImage, useBackground } from '../newtab/Background';
import { BUTTON, Card, Toggle } from './Controls';

export function NewTabSettings() {
  const current = usePreference('newTab.background');
  const { style } = useBackground();
  const [error, setError] = useState('');
  const upload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      await window.webcrm.settings.setBackgroundImage(await compressImage(file));
      setError('');
    } catch (reason) {
      setError(errorText(reason));
    }
  };
  return (
    <>
      <Card title="Hiện trên trang tab mới">
        <Toggle name="newTab.clock" label="Ngày giờ" />
        <Toggle name="newTab.news" label="Bốn cột tin mới" note={`Lấy tin và video từ ${SOURCE_NAMES.join(', ')}. Video lấy từ kênh YouTube của các nguồn này. Tắt thì WebCRM không gọi tới các trang này.`} />
        <Toggle name="newTab.shortcuts" label="Lối tắt của bạn" />
        <Toggle name="newTab.favorites" label="Yêu thích" note="Các dấu trang đầu tiên trên thanh dấu trang." />
        <Toggle name="newTab.recent" label="Website truy cập gần đây" />
      </Card>
      <Card title="Hình nền">
        <div className="py-3">
          <div role="radiogroup" aria-label="Hình nền" className="grid grid-cols-3 gap-3">
            {BACKGROUNDS.filter((id) => id !== 'image' || current === 'image').map((id) => (
              <button key={id} type="button" role="radio" aria-checked={id === current} onClick={() => void setPreference('newTab.background', id)} className={`rounded-xl border p-1.5 text-left text-xs ${id === current ? 'border-blue-600 ring-2 ring-blue-600' : 'border-slate-300 dark:border-slate-600'}`}>
                <span className="mb-1.5 block h-16 rounded-lg" style={id === 'image' ? style : { background: BACKGROUND_STYLES[id].css }} />
                {BACKGROUND_STYLES[id].label}
              </button>
            ))}
          </div>
          <label className={`${BUTTON} mt-4 inline-block has-focus-visible:outline-2`}>
            Chọn ảnh từ máy…
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void upload(e)} />
          </label>
          {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{error}</p>}
        </div>
      </Card>
    </>
  );
}
