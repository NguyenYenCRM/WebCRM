import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { EngineInput } from '../../../shared/ipc';
import type { SearchEngine, SearchEngineList } from '../../../shared/types';
import { isValidSearchTemplate } from '../../../shared/address';
import { errorText } from '../../utils/errors';
import { IconButton } from '../browser/IconButton';

const BLANK: EngineInput = { name: '', searchUrl: '' };
const FIELD = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm select-text dark:border-slate-600 dark:bg-slate-900';

export function SearchEngines() {
  const [list, setList] = useState<SearchEngineList | null>(null);
  const [form, setForm] = useState<EngineInput>(BLANK);
  const [error, setError] = useState('');
  const { engines } = window.webcrm;

  useEffect(() => {
    void window.webcrm.engines.list().then(setList);
  }, []);

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!form.name.trim()) return setError('Hãy đặt tên cho công cụ tìm kiếm.');
    if (!isValidSearchTemplate(form.searchUrl.trim())) {
      return setError('URL phải bắt đầu bằng http:// hoặc https:// và có %s ở chỗ của từ khóa.');
    }
    try {
      setList(await engines.save(form));
      setForm(BLANK);
      setError('');
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  const edit = (e: SearchEngine): void => setForm({ id: e.id, name: e.name, searchUrl: e.searchUrl });

  return (
    <>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Công cụ được chọn sẽ dùng khi bạn gõ từ khóa vào thanh địa chỉ.</p>
      <ul className="mt-4">
        {list?.engines.map((e) => (
          <li key={e.id} className="flex items-center gap-2 rounded-lg px-1 hover:bg-slate-500/10">
            <label className="flex min-w-0 flex-1 items-center gap-3 py-2">
              <input type="radio" name="engine" className="accent-blue-600" checked={e.id === list.defaultId} onChange={() => { setList({ ...list, defaultId: e.id }); void engines.setDefault(e.id).then(setList); }} />
              <span className="shrink-0 text-sm font-medium">{e.name}</span>
              <span className="truncate text-xs text-slate-500 dark:text-slate-400">{e.searchUrl}</span>
            </label>
            <IconButton icon={Pencil} label={`Sửa ${e.name}`} onClick={() => edit(e)} />
            <IconButton icon={Trash2} label={`Xóa ${e.name}`} disabled={list.engines.length <= 1} onClick={() => void engines.remove(e.id).then(setList)} />
          </li>
        ))}
      </ul>
      <form onSubmit={(e) => void save(e)} className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-white/10">
        <h3 className="text-sm font-semibold">{form.id ? 'Sửa công cụ' : 'Thêm công cụ mới'}</h3>
        <input className={FIELD} aria-label="Tên công cụ" placeholder="Tên, ví dụ: Wikipedia" maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className={FIELD} aria-label="URL tìm kiếm" placeholder="https://vi.wikipedia.org/w/index.php?search=%s" maxLength={2000} value={form.searchUrl} onChange={(e) => setForm({ ...form, searchUrl: e.target.value })} />
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          {form.id && <button type="button" className="rounded-lg px-4 py-2 text-sm hover:bg-slate-500/10" onClick={() => { setForm(BLANK); setError(''); }}>Hủy sửa</button>}
          <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">{form.id ? 'Lưu' : 'Thêm'}</button>
        </div>
      </form>
    </>
  );
}
