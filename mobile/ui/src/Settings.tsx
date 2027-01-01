import { ChevronRight, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ACCENTS, BUILTIN_ENGINES, readEngine, type Settings } from './model';
import { MAX_ALLOWED, readSite } from '../../../shared/safety';
import { native } from './native';
import { Screen, show } from './Panels';
import { allEngines, changeSettings, checkUpdate, clearHistory, notify, openTab, useStore, AUTHOR, VERSION } from './store';

export function SettingsPanel() {
  const s = useStore();
  const { settings, update } = s;
  return (
    <Screen title="Cài đặt">
      <Group title="Tài khoản">
        <button type="button" className="setting" onClick={() => show('account')}>
          <span>{s.account.email ?? 'Đăng nhập và đồng bộ'}<small>{s.account.email ? 'Dấu trang giống nhau trên máy tính và điện thoại.' : 'Có ngay dấu trang của bạn trên máy tính.'}</small></span><ChevronRight size={18} aria-hidden />
        </button>
      </Group>
      <Group title="Giao diện">
        <Choice label="Sáng, tối" value={settings.theme} options={[['auto', 'Theo máy'], ['light', 'Sáng'], ['dark', 'Tối']]} onChange={(theme) => changeSettings({ theme: theme as Settings['theme'] })} />
        <Choice label="Màu nhấn" value={settings.accent} options={ACCENTS} onChange={(accent) => changeSettings({ accent: accent as Settings['accent'] })} />
      </Group>
      <Group title="Tab và trang chủ">
        <Toggle label="Mở lại các tab lần trước" on={settings.restoreTabs} onChange={(restoreTabs) => changeSettings({ restoreTabs })} />
        <Toggle label="Hiện tin mới ở trang chủ" on={settings.news} onChange={(news) => changeSettings({ news })} />
      </Group>
      <Group title="Tìm kiếm">
        <Choice label="Công cụ tìm kiếm" value={settings.engine} options={allEngines(s).map((e) => [e.id, e.name] as const)} onChange={(engine) => changeSettings({ engine })} />
        <Toggle label="Gợi ý khi gõ" detail="Chữ bạn gõ được gửi tới công cụ tìm kiếm, trừ trong tab riêng tư." on={settings.suggestions} onChange={(suggestions) => changeSettings({ suggestions })} />
        <Engines />
      </Group>
      <Group title="Riêng tư">
        <button type="button" className="setting" onClick={() => show('clear')}><span>Xóa dữ liệu duyệt web</span><ChevronRight size={18} aria-hidden /></button>
      </Group>
      <Group title="Chặn trang xấu">
        <Toggle label="Chặn trang nguy hiểm" detail="Trang lừa đảo, giả mạo và chứa mã độc." on={settings.blockDanger} onChange={(blockDanger) => changeSettings({ blockDanger })} />
        <Toggle label="Chặn trang khiêu dâm" on={settings.blockAdult} onChange={(blockAdult) => changeSettings({ blockAdult })} />
        <Toggle label="Chặn trang cờ bạc, cá cược" on={settings.blockGambling} onChange={(blockGambling) => changeSettings({ blockGambling })} />
        <AllowedSites />
      </Group>
      <Group title="Giới thiệu và cập nhật">
        <p className="setting"><span>WebCRM {VERSION}<small>Tác giả: {AUTHOR}</small></span></p>
        <Toggle label="Tự kiểm tra bản mới" on={settings.checkUpdates} onChange={(checkUpdates) => changeSettings({ checkUpdates })} />
        {update.status === 'available'
          ? (
            <div className="setting column">
              <b>Đã có bản {update.version}</b>
              {update.message && <p className="notes">{update.message}</p>}
              {s.platform === 'ios' && <p className="muted">Trên iPhone và iPad, bản mới được cài từ máy Mac như lần đầu.</p>}
              <button type="button" className="primary" onClick={() => openTab(update.url!, { private: false })}>{s.platform === 'ios' ? 'Xem bản mới' : 'Tải bản mới'}</button>
            </div>
          )
          : <button type="button" className="setting" disabled={update.status === 'checking'} onClick={() => void checkUpdate(false)}><span>{update.status === 'checking' ? 'Đang kiểm tra…' : 'Kiểm tra ngay'}<small role="status">{update.status === 'current' ? 'Bạn đang dùng bản mới nhất.' : update.message}</small></span></button>}
      </Group>
    </Screen>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => <section><h2 className="group">{title}</h2><div className="card settings">{children}</div></section>;
const Toggle = ({ label, detail, on, onChange }: { label: string; detail?: string; on: boolean; onChange(on: boolean): void }) => (
  <button type="button" className="setting" role="switch" aria-checked={on} onClick={() => onChange(!on)}><span>{label}{detail && <small>{detail}</small>}</span><i className="switch" aria-hidden /></button>
);
const Choice = ({ label, value, options, onChange }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange(value: string): void }) => (
  <label className="setting"><span>{label}</span><select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
);

function AllowedSites() {
  const { allowed } = useStore().settings;
  const [text, setText] = useState('');
  const add = (): void => {
    const site = readSite(text);
    if (!site) return notify('Hãy nhập tên trang, ví dụ tentrang.vn');
    if (allowed.length >= MAX_ALLOWED) return notify(`Chỉ lưu được ${MAX_ALLOWED} trang. Hãy xóa bớt trang cũ.`);
    changeSettings({ allowed: [...new Set([...allowed, site])].sort() });
    setText('');
  };
  return (
    <details className="setting column">
      <summary>Trang luôn được mở{allowed.length > 0 ? ` (${allowed.length})` : ''}</summary>
      {allowed.map((site) => (
        <p key={site} className="setting"><span>{site}</span>
          <button type="button" className="icon-button" aria-label={`Bỏ ${site}`} onClick={() => changeSettings({ allowed: allowed.filter((x) => x !== site) })}><Trash2 /></button></p>
      ))}
      <form className="form" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <label>Thêm trang bị chặn nhầm<input value={text} inputMode="url" autoCapitalize="none" autoCorrect="off" placeholder="tentrang.vn" onChange={(e) => setText(e.target.value)} /></label>
        <button type="submit">Thêm</button>
      </form>
    </details>
  );
}

function Engines() {
  const { engines, settings } = useStore();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const add = (): void => {
    const engine = readEngine(name, url);
    if (!engine) return notify('Cần tên và địa chỉ có %s ở chỗ đặt từ khóa, ví dụ https://vi.wikipedia.org/w/index.php?search=%s');
    useStore.setState({ engines: [...engines, engine] });
    setName('');
    setUrl('');
  };
  return (
    <details className="setting column">
      <summary>Thêm công cụ tìm kiếm</summary>
      {engines.map((e) => (
        <p key={e.id} className="setting"><span>{e.name}<small>{e.search}</small></span>
          <button type="button" className="icon-button" aria-label={`Xóa ${e.name}`} onClick={() => {
            useStore.setState({ engines: engines.filter((x) => x.id !== e.id) });
            if (settings.engine === e.id) changeSettings({ engine: BUILTIN_ENGINES[0]!.id });
          }}><Trash2 /></button></p>
      ))}
      <form className="form" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <label>Tên<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Địa chỉ, dùng %s cho từ khóa<input value={url} inputMode="url" autoCapitalize="none" autoCorrect="off" onChange={(e) => setUrl(e.target.value)} /></label>
        <button type="submit">Thêm</button>
      </form>
    </details>
  );
}

const RANGES = [['hour', '1 giờ qua'], ['day', '24 giờ qua'], ['week', '7 ngày qua'], ['all', 'Toàn bộ']] as const;
const LENGTH: Record<string, number> = { hour: 3_600_000, day: 86_400_000, week: 604_800_000 };

export function ClearData() {
  const [range, setRange] = useState<string>('all');
  const [history, setHistory] = useState(true);
  const [cookies, setCookies] = useState(false);
  const [cache, setCache] = useState(true);
  const [busy, setBusy] = useState(false);
  const run = async (): Promise<void> => {
    setBusy(true);
    try {
      if (cookies || cache) await native('clearData', { cookies, cache });
      if (history) clearHistory(range === 'all' ? 0 : Date.now() - LENGTH[range]!);
      show(null);
      notify('Đã xóa dữ liệu bạn chọn.');
    } catch {
      notify('Chưa xóa được dữ liệu website. Hãy thử lại.');
    }
    setBusy(false);
  };
  return (
    <Screen title="Xóa dữ liệu duyệt web" back="settings">
      <div className="card settings">
        <Toggle label="Lịch sử" on={history} onChange={setHistory} />
        {history && <Choice label="Khoảng thời gian" value={range} options={RANGES} onChange={setRange} />}
        <Toggle label="Cookie và dữ liệu website" detail="Xóa toàn bộ, bạn sẽ bị đăng xuất khỏi các website." on={cookies} onChange={setCookies} />
        <Toggle label="Bộ nhớ đệm" detail="Xóa toàn bộ hình và file tạm." on={cache} onChange={setCache} />
      </div>
      <button type="button" className="primary danger-fill" disabled={busy || !(history || cookies || cache)} onClick={() => void run()}>{busy ? 'Đang xóa…' : 'Xóa'}</button>
    </Screen>
  );
}
