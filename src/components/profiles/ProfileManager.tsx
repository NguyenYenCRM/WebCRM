import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { AVATARS, type ProfileInfo } from '../../../shared/privacy';
import { useBrowserStore } from '../../stores/browser-store';
import { errorText } from '../../utils/errors';
import { IconButton } from '../browser/IconButton';
import { Avatar, AVATAR_STYLES } from './Avatar';

type Form = Omit<ProfileInfo, 'id'> & { id: string | null };
const BLANK: Form = { id: null, name: '', avatar: 'briefcase' };

/** `onDone` được gọi khi đã chuyển sang cửa sổ của hồ sơ khác. */
export function ProfileManager({ onDone }: { onDone?: () => void }) {
  const current = useBrowserStore((s) => s.profile);
  const [list, setList] = useState<ProfileInfo[]>([]);
  const [form, setForm] = useState<Form>(BLANK);
  const [error, setError] = useState('');
  const { profiles } = window.webcrm;
  const refresh = (): Promise<void> => window.webcrm.profiles.list().then(setList);
  useEffect(() => void refresh(), []);

  const attempt = async (work: () => Promise<void>): Promise<void> => {
    try {
      await work();
      setError('');
    } catch (reason) {
      setError(errorText(reason));
    }
  };
  const save = (event: FormEvent): void => {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) return setError('Hãy đặt tên cho hồ sơ.');
    void attempt(async () => {
      if (form.id) await profiles.update(form.id, name, form.avatar);
      else {
        await profiles.create(name, form.avatar);
        onDone?.(); // Cửa sổ của hồ sơ mới vừa mở ra phía trước.
      }
      setForm(BLANK);
      await refresh();
    });
  };
  const remove = (id: string): Promise<void> => attempt(async () => {
    if (await profiles.remove(id)) {
      setForm(BLANK);
      await refresh();
    }
  });

  return (
    <>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Mỗi hồ sơ có cookie, đăng nhập, dấu trang, lịch sử và tab riêng, không dùng chung với hồ sơ khác.</p>
      <ul className="mt-4 max-h-56 overflow-y-auto">
        {list.map((p) => (
          <li key={p.id} className="flex items-center gap-2 rounded-lg px-1 hover:bg-slate-500/10">
            <button type="button" className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left" title={`Mở hồ sơ ${p.name}`} onClick={() => { void profiles.open(p.id); onDone?.(); }}>
              <Avatar avatar={p.avatar} size="size-8" />
              <span className="truncate text-sm font-medium">{p.name}</span>
              {p.id === current.id && <span className="shrink-0 text-xs text-blue-700 dark:text-blue-300">Đang dùng</span>}
            </button>
            <IconButton icon={Pencil} label={`Sửa ${p.name}`} onClick={() => { setForm(p); setError(''); }} />
            <IconButton icon={Trash2} label={`Xóa ${p.name}`} disabled={list.length <= 1} onClick={() => void remove(p.id)} />
          </li>
        ))}
      </ul>
      <form onSubmit={save} className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-white/10">
        <h3 className="text-sm font-semibold">{form.id ? 'Sửa hồ sơ' : 'Thêm hồ sơ mới'}</h3>
        <input
          aria-label="Tên hồ sơ"
          placeholder="Tên, ví dụ: Công việc"
          maxLength={60}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm select-text dark:border-slate-600 dark:bg-slate-900"
        />
        <fieldset>
          <legend className="mb-2 text-sm">Ảnh đại diện</legend>
          <div className="flex flex-wrap gap-2">
            {AVATARS.map((avatar) => (
              <label key={avatar} title={AVATAR_STYLES[avatar].label} className="rounded-full p-0.5 has-checked:ring-2 has-checked:ring-blue-500 has-focus-visible:outline-2">
                <input type="radio" name="avatar" className="sr-only" aria-label={AVATAR_STYLES[avatar].label} checked={form.avatar === avatar} onChange={() => setForm({ ...form, avatar })} />
                <Avatar avatar={avatar} size="size-9" />
              </label>
            ))}
          </div>
        </fieldset>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          {form.id && <button type="button" className="rounded-lg px-4 py-2 text-sm hover:bg-slate-500/10" onClick={() => { setForm(BLANK); setError(''); }}>Hủy sửa</button>}
          <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">{form.id ? 'Lưu' : 'Tạo và mở'}</button>
        </div>
      </form>
    </>
  );
}
