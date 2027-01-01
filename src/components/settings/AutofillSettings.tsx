import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { PEOPLE_MAX, PERSON_FIELD_MAX, PERSON_FIELDS, PERSON_LABELS, type Person, type PersonField } from '../../../shared/tools';
import { errorText } from '../../utils/errors';
import { IconButton } from '../browser/IconButton';
import { Dialog } from '../browser/Dialog';
import { BUTTON, Card, Row } from './Controls';

const EMPTY = { id: '', ...Object.fromEntries(PERSON_FIELDS.map((f) => [f, ''])) } as Person;
const summary = (p: Person): string => [p.phone, p.email, p.street, p.ward, p.district, p.city].filter(Boolean).join(', ');

export function AutofillSettings() {
  const [people, setPeople] = useState<Person[]>([]);
  const [editing, setEditing] = useState<Person | null>(null);
  const refresh = (): Promise<void> => window.webcrm.tools.people().then(setPeople);
  useEffect(() => void refresh(), []);
  const save = async (list: Person[]): Promise<void> => {
    await window.webcrm.tools.savePeople(list);
    await refresh();
    setEditing(null);
  };
  return (
    <>
      <Card title="Địa chỉ và thông tin liên lạc" note="Trên website, bấm chuột phải vào một ô nhập rồi chọn Điền thông tin của tôi. Thông tin chỉ nằm trên máy này và website chỉ nhận được khi bạn chọn điền.">
        {people.map((person) => (
          <Row key={person.id} label={person.name || person.email || person.phone || 'Chưa có tên'} note={summary(person)}>
            <span className="flex shrink-0">
              <IconButton icon={Pencil} label={`Sửa ${person.name}`} onClick={() => setEditing(person)} />
              <IconButton icon={Trash2} label={`Xóa ${person.name}`} onClick={() => void save(people.filter((p) => p !== person))} />
            </span>
          </Row>
        ))}
        <Row label="Thêm thông tin điền sẵn" note={people.length ? '' : 'Chưa có thông tin nào.'}>
          <button type="button" disabled={people.length >= PEOPLE_MAX} className={`${BUTTON} flex items-center gap-1.5 disabled:opacity-50`} onClick={() => setEditing(EMPTY)}><Plus className="size-4" aria-hidden />Thêm</button>
        </Row>
      </Card>
      {editing && <Editor person={editing} onClose={() => setEditing(null)} onSave={(p) => save(p.id ? people.map((o) => (o.id === p.id ? p : o)) : [...people, p])} />}
    </>
  );
}

const WIDE: ReadonlySet<PersonField> = new Set(['name', 'company', 'street']);

function Editor({ person, onClose, onSave }: { person: Person; onClose: () => void; onSave: (person: Person) => Promise<void> }) {
  const [draft, setDraft] = useState(person);
  const [error, setError] = useState('');
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (PERSON_FIELDS.every((f) => !draft[f].trim())) return setError('Hãy điền ít nhất một ô.');
    onSave(draft).catch((reason: unknown) => setError(errorText(reason)));
  };
  return (
    <Dialog title={person.id ? 'Sửa thông tin' : 'Thêm thông tin'} onClose={onClose}>
      <form onSubmit={submit} className="mt-4 grid grid-cols-2 gap-3 text-sm">
        {PERSON_FIELDS.map((field) => (
          <label key={field} className={WIDE.has(field) ? 'col-span-2' : ''}>
            {PERSON_LABELS[field]}
            <input autoFocus={field === 'name'} autoComplete="off" spellCheck={false} maxLength={PERSON_FIELD_MAX} value={draft[field]} onChange={(e) => setDraft({ ...draft, [field]: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 select-text dark:border-slate-600 dark:bg-slate-900" />
          </label>
        ))}
        {error && <p role="alert" className="col-span-2 text-red-700 dark:text-red-400">{error}</p>}
        <div className="col-span-2 flex justify-end gap-2 pt-2">
          <button type="button" className={BUTTON} onClick={onClose}>Hủy</button>
          <button type="submit" className="rounded-lg bg-blue-600 px-4 py-1.5 font-medium text-white hover:bg-blue-700">Lưu</button>
        </div>
      </form>
    </Dialog>
  );
}
