import { ContactRound, Download, Gauge, Info, KeyRound, Palette, PanelsTopLeft, Puzzle, RefreshCw, Search, Settings, Shield, ShieldAlert, ShieldCheck, Sparkles, Users, type LucideIcon } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { SearchEngines } from '../components/navigation/SearchEngines';
import { ProfileManager } from '../components/profiles/ProfileManager';
import { AboutSettings } from '../components/settings/AboutSettings';
import { AiSettings } from '../components/settings/AiSettings';
import { AdBlockSettings } from '../components/settings/AdBlockSettings';
import { AppearanceSettings } from '../components/settings/AppearanceSettings';
import { AutofillSettings } from '../components/settings/AutofillSettings';
import { Card, matches, SettingsQuery } from '../components/settings/Controls';
import { DownloadSettings } from '../components/settings/DownloadSettings';
import { ExtensionSettings } from '../components/settings/ExtensionSettings';
import { GeneralSettings } from '../components/settings/GeneralSettings';
import { NewTabSettings } from '../components/settings/NewTabSettings';
import { PasswordSettings } from '../components/settings/PasswordSettings';
import { PrivacySettings } from '../components/settings/PrivacySettings';
import { SafetySettings } from '../components/settings/SafetySettings';
import { SyncSettings } from '../components/settings/SyncSettings';
import { SystemSettings } from '../components/settings/SystemSettings';
import { fold } from '../utils/fold';
import { useBrowserStore } from '../stores/browser-store';
import { useSettingsSection, type SettingsSection } from './settings-section';

const SECTIONS: { id: SettingsSection; label: string; icon: LucideIcon; View: ComponentType }[] = [
  { id: 'general', label: 'Chung', icon: Settings, View: GeneralSettings },
  { id: 'appearance', label: 'Giao diện', icon: Palette, View: AppearanceSettings },
  { id: 'newtab', label: 'Trang tab mới', icon: PanelsTopLeft, View: NewTabSettings },
  { id: 'search', label: 'Công cụ tìm kiếm', icon: Search, View: () => <Card><div className="py-3"><SearchEngines /></div></Card> },
  { id: 'downloads', label: 'Tải xuống', icon: Download, View: DownloadSettings },
  { id: 'passwords', label: 'Mật khẩu', icon: KeyRound, View: PasswordSettings },
  { id: 'privacy', label: 'Riêng tư và bảo mật', icon: ShieldCheck, View: PrivacySettings },
  { id: 'ads', label: 'Chặn quảng cáo', icon: Shield, View: AdBlockSettings },
  { id: 'safety', label: 'Chặn trang xấu', icon: ShieldAlert, View: SafetySettings },
  { id: 'autofill', label: 'Thông tin điền sẵn', icon: ContactRound, View: AutofillSettings },
  { id: 'profiles', label: 'Hồ sơ', icon: Users, View: () => <Card><div className="py-3"><ProfileManager /></div></Card> },
  { id: 'sync', label: 'Đăng nhập, đồng bộ', icon: RefreshCw, View: SyncSettings },
  { id: 'extensions', label: 'Tiện ích mở rộng', icon: Puzzle, View: ExtensionSettings },
  { id: 'ai', label: 'Trợ lý AI', icon: Sparkles, View: AiSettings },
  { id: 'system', label: 'Hệ thống và hiệu năng', icon: Gauge, View: SystemSettings },
  { id: 'about', label: 'Giới thiệu và cập nhật', icon: Info, View: AboutSettings }
];

export function SettingsPage() {
  const section = useSettingsSection((s) => s.section);
  const profile = useBrowserStore((s) => s.profile.name);
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  const [text, setText] = useState('');
  const query = fold(text).trim();
  const { label, View } = SECTIONS.find((s) => s.id === section)!;
  return (
    <main className="flex h-full bg-slate-50 text-slate-800 dark:bg-slate-900 dark:text-slate-100">
      <nav aria-label="Nhóm cài đặt" className="w-56 shrink-0 overflow-y-auto border-r border-slate-200 p-3 dark:border-white/10">
        <h1 className="px-3 pt-2 pb-3 text-lg font-semibold">Cài đặt</h1>
        <input
          type="search" aria-label="Tìm trong cài đặt" placeholder="Tìm trong cài đặt" maxLength={100} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') setText(''); }}
          className="mb-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm select-text dark:border-slate-600 dark:bg-slate-800"
        />
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={id === section && !query ? 'page' : undefined}
            onClick={() => { setText(''); useSettingsSection.setState({ section: id }); }}
            className={`flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm ${id === section && !query ? 'bg-blue-600/10 font-medium text-blue-800 dark:bg-blue-400/15 dark:text-blue-200' : 'hover:bg-slate-500/10'}`}
          >
            <Icon className="size-4 shrink-0" aria-hidden />{label}
          </button>
        ))}
      </nav>
      <div key={query ? 'tim' : section} className="min-w-0 flex-1 overflow-y-auto px-8 py-6">
        {query ? <Results query={query} /> : <div className="mx-auto max-w-3xl">
          <h2 className="text-xl font-semibold">{label}</h2>
          <p className="mt-1 mb-5 text-sm text-slate-600 dark:text-slate-300">
            Áp dụng cho hồ sơ "{profile}"{isPrivate ? ', kể cả cửa sổ thường' : ''}.
          </p>
          <View />
        </div>}
      </div>
    </main>
  );
}

/** Mọi mục đều được vẽ, mỗi dòng tự ẩn nếu không khớp; mục không còn dòng nào thì ẩn theo. */
function Results({ query }: { query: string }) {
  return (
    <div className="group/results mx-auto max-w-3xl">
      <p role="status" className="hidden text-sm group-not-has-data-hit/results:block">Không có cài đặt nào khớp.</p>
      {SECTIONS.map(({ id, label, View }) => {
        const whole = matches(query, label);
        return (
          <section key={id} aria-label={label} data-hit={whole || undefined} className={whole ? '' : 'not-has-data-hit:hidden'}>
            <h2 className="mb-3 text-base font-semibold">{label}</h2>
            <SettingsQuery value={whole ? '' : query}><View /></SettingsQuery>
          </section>
        );
      })}
    </div>
  );
}
