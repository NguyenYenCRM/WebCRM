import { useState, type FormEvent } from 'react';
import { GROUP_COLORS, GROUP_NAME_MAX, type TabGroup } from '../../../shared/tools';
import { Dialog } from '../browser/Dialog';
import { GROUP_STYLES } from './group-colors';

export function GroupEditor({ group, onClose }: { group: TabGroup; onClose: () => void }) {
  const [name, setName] = useState(group.name);
  const [color, setColor] = useState(group.color);
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void window.webcrm.groups.update(group.id, name, color).then(onClose);
  };
  return (
    <Dialog title="Nhóm tab" onClose={onClose}>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <label className="block text-sm">
          Tên nhóm
          <input autoFocus maxLength={GROUP_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Học tập" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 select-text dark:border-slate-600 dark:bg-slate-900" />
        </label>
        <div role="radiogroup" aria-label="Màu nhóm" className="flex flex-wrap gap-2.5">
          {GROUP_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={c === color} aria-label={GROUP_STYLES[c].label} title={GROUP_STYLES[c].label} onClick={() => setColor(c)} className={`size-8 rounded-full ring-offset-2 ring-offset-white dark:ring-offset-slate-800 ${GROUP_STYLES[c].solid} ${c === color ? 'ring-2 ring-slate-600 dark:ring-slate-200' : ''}`} />
          ))}
        </div>
        <div className="flex justify-end">
          <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">Xong</button>
        </div>
      </form>
    </Dialog>
  );
}
