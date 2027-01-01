import { useEffect, useState, type FormEvent } from 'react';
import { setPreference, usePreference } from '../../stores/preferences';
import { errorText } from '../../utils/errors';
import { TranslateSettings } from './TranslateSettings';
import { BUTTON, Card, Choice, Row, Toggle } from './Controls';
import { DefaultBrowser, ImportBookmarks } from './SystemSettings';

export function GeneralSettings() {
  return (
    <>
      <Card title="Khi mở WebCRM">
        <Choice name="general.startup" label="Trang mở khi khởi động" note="Áp dụng cho lần mở ứng dụng kế tiếp." options={[
          ['restore', 'Các tab của lần trước'], ['newtab', 'Trang tab mới'], ['home', 'Trang chủ']
        ]} />
        <Homepage />
        <DefaultBrowser />
      </Card>
      <ImportBookmarks />
      <Card title="Ngôn ngữ">
        <Choice name="general.languages" label="Ngôn ngữ ưu tiên khi xem website" note="Website nào có ngôn ngữ này sẽ tự chọn. Các tab đang mở cần tải lại. Giao diện WebCRM hiện chỉ có tiếng Việt." options={[
          ['system', 'Theo hệ điều hành'], ['vi', 'Tiếng Việt'], ['en', 'English'], ['fr', 'Français'], ['it', 'Italiano'],
          ['es', 'Español'], ['de', 'Deutsch'], ['ko', '한국어'], ['ja', '日本語'], ['zh', '中文']
        ]} />
      </Card>
      <TranslateSettings />
      <Card title="Công cụ">
        <Toggle name="tools.devTools" label="Công cụ nhà phát triển" note="Cho phép mở bằng F12 (Mac: Cmd+Option+I) hoặc từ menu chuột phải." />
      </Card>
    </>
  );
}

function Homepage() {
  const saved = usePreference('general.homepage');
  const [text, setText] = useState(saved);
  const [error, setError] = useState('');
  useEffect(() => setText(saved), [saved]);
  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    try {
      await setPreference('general.homepage', text);
      setError('');
    } catch (reason) {
      setError(errorText(reason));
    }
  };
  return (
    <Row label="Trang chủ" note="Mở khi bấm nút ngôi nhà. Để trống để dùng trang tab mới." htmlFor="homepage">
      <form onSubmit={(e) => void save(e)} className="w-80 shrink-0">
        <span className="flex gap-2">
          <input id="homepage" placeholder="Trang tab mới" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm select-text dark:border-slate-600 dark:bg-slate-900" />
          <button type="submit" disabled={text === saved} className={`${BUTTON} disabled:opacity-50`}>Lưu</button>
        </span>
        {error && <span role="alert" className="mt-1 block text-xs text-red-700 dark:text-red-400">{error}</span>}
      </form>
    </Row>
  );
}
