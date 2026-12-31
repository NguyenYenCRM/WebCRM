import { DECISIONS, type Decision, type SiteSetting } from '../../../shared/privacy';
import { DECISION_LABELS, PERMISSIONS } from './labels';

interface Props {
  setting: SiteSetting;
  onChange: (decision: Decision) => void;
}

export function SettingRow({ setting, onChange }: Props) {
  const { icon: Icon, label } = PERMISSIONS[setting.permission];
  return (
    <li className="flex h-10 items-center gap-3">
      <Icon className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />
      <span className="flex-1 text-sm">{label}</span>
      <select
        aria-label={`Quyền ${label} của ${new URL(setting.origin).host}`}
        value={setting.decision}
        onChange={(e) => onChange(e.target.value as Decision)}
        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-900"
      >
        {DECISIONS.map((d) => <option key={d} value={d}>{DECISION_LABELS[d]}</option>)}
      </select>
    </li>
  );
}
