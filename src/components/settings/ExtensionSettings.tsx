import { useId, useState, type FormEvent } from 'react';
import type { ExtensionItem } from '../../../shared/extensions';
import { useLibrary } from '../../hooks/useLibrary';
import { startInstall } from '../../stores/extension-install';
import { usePreference } from '../../stores/preferences';
import { ExtensionIcon } from '../extensions/ExtensionIcon';
import { BUTTON, Card, Row, Switch } from './Controls';

const STORE = 'https://chromewebstore.google.com/category/extensions';
const load = (): Promise<ExtensionItem[]> => window.webcrm.extensions.list();

export function ExtensionSettings() {
  const items = useLibrary('extensions', load);
  const doNotTrack = usePreference('privacy.doNotTrack');
  const filters = items?.some((i) => i.enabled && i.permissions.some((p) => /^(Chặn|Xem các yêu cầu mạng)/.test(p)));
  return (
    <>
      <AddCard />
      {doNotTrack && filters && (
        <p role="note" className="mb-5 rounded-xl bg-amber-500/15 px-4 py-3 text-sm">
          "Yêu cầu không theo dõi" đang tạm ngừng, vì WebCRM không gửi được yêu cầu này cùng lúc với tiện ích lọc nội dung.
        </p>
      )}
      <Card title="Tiện ích đã thêm">
        {items?.length === 0 && <p className="py-4 text-sm">Chưa có tiện ích nào.</p>}
        {items?.map((item) => <Item key={item.id} item={item} />)}
      </Card>
      <Card title="Loại nào dùng được">
        <p className="py-3 text-sm">
          WebCRM chạy được một phần các tiện ích của Chrome. Tiện ích đổi giao diện trang, ghi chú, dịch và phần lớn tiện ích có cửa sổ nhỏ thường chạy được.
          Tiện ích cần thanh bên, đăng nhập bằng tài khoản Google hoặc chỉ hoạt động khi bấm nút trên trang có thể không chạy. Hộp thoại thêm tiện ích ghi rõ phần thiếu.
        </p>
      </Card>
    </>
  );
}

function AddCard() {
  const { prepare } = window.webcrm.extensions;
  const [address, setAddress] = useState('');
  const id = useId();
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (address.trim()) void startInstall(() => prepare('store', address.trim())).then(() => setAddress(''));
  };
  return (
    <Card title="Thêm tiện ích" note="Bạn sẽ được xem các quyền tiện ích đòi trước khi nó được cài.">
      <Row label="Từ Chrome Web Store" note='Mở trang của tiện ích rồi bấm "Thêm vào WebCRM" cạnh thanh địa chỉ.'>
        <button type="button" className={BUTTON} onClick={() => void window.webcrm.navigate(STORE, true)}>Mở cửa hàng</button>
      </Row>
      <form onSubmit={submit} className="flex items-center gap-2 py-3">
        <label htmlFor={id} className="sr-only">Liên kết tiện ích</label>
        <input id={id} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Hoặc dán liên kết của tiện ích vào đây" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900" />
        <button type="submit" disabled={!address.trim()} className={`${BUTTON} disabled:opacity-50`}>Thêm</button>
      </form>
      <Row label="Từ máy của bạn" note="File .crx, .zip, hoặc thư mục đã giải nén">
        <div className="flex gap-2">
          <button type="button" className={BUTTON} onClick={() => void startInstall(() => prepare('file'))}>Chọn file</button>
          <button type="button" className={BUTTON} onClick={() => void startInstall(() => prepare('folder'))}>Chọn thư mục</button>
        </div>
      </Row>
    </Card>
  );
}

function Item({ item }: { item: ExtensionItem }) {
  const { setEnabled, setPinned, remove, openOptions, findUpdate } = window.webcrm.extensions;
  const id = useId();
  return (
    <article aria-label={item.name} className="py-4">
      <div className="flex items-start gap-3">
        <ExtensionIcon icon={item.icon} className={`size-10 ${item.enabled ? '' : 'opacity-50 grayscale'}`} />
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="text-sm font-medium break-words">{item.name}</label>
          <span className="ml-2 text-xs text-slate-600 dark:text-slate-400">{item.version}</span>
          {item.description && <p className="text-xs break-words text-slate-600 dark:text-slate-400">{item.description}</p>}
          {item.error && <p role="alert" className="mt-1 text-xs break-words text-red-700 dark:text-red-400">{item.error}</p>}
          <details className="mt-1.5 text-xs">
            <summary className="cursor-pointer text-blue-700 dark:text-blue-300">Quyền và giới hạn</summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {[...(item.permissions.length ? item.permissions : ['Không đòi quyền đặc biệt nào']), ...item.limits].map((t) => <li key={t}>{t}</li>)}
              <li>Mã: <span className="select-text">{item.id}</span></li>
            </ul>
          </details>
        </div>
        <Switch id={id} checked={item.enabled} onChange={(on) => void setEnabled(item.id, on)} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2 pl-13">
        <button type="button" className={BUTTON} onClick={() => void setPinned(item.id, !item.pinned)}>{item.pinned ? 'Ẩn khỏi thanh công cụ' : 'Hiện trên thanh công cụ'}</button>
        {item.hasOptions && item.enabled && <button type="button" className={BUTTON} onClick={() => void openOptions(item.id)}>Tùy chọn</button>}
        {item.source === 'store' && <button type="button" className={BUTTON} onClick={() => void startInstall(() => findUpdate(item.id), `${item.name} đang là bản mới nhất.`)}>Tìm bản mới</button>}
        <button type="button" className={`${BUTTON} text-red-700 dark:text-red-400`} onClick={() => void remove(item.id)}>Gỡ</button>
      </div>
    </article>
  );
}
