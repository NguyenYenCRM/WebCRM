import type { TabGroup } from '../../../shared/tools';
import { GROUP_STYLES, UNNAMED_GROUP } from './group-colors';

/** Nhãn đứng trước các tab của nhóm: bấm để thu gọn hoặc mở rộng, chuột phải để sửa. */
export function GroupChip({ group, count, lastTabId }: { group: TabGroup; count: number; lastTabId: string }) {
  const name = group.name || UNNAMED_GROUP;
  return (
    <button
      type="button"
      aria-expanded={!group.collapsed}
      aria-label={`Nhóm ${name}, ${count} tab`}
      title={`${name} (${count} tab). Bấm để ${group.collapsed ? 'mở rộng' : 'thu gọn'}.`}
      data-after-tab={group.collapsed ? lastTabId : undefined}
      onClick={() => void window.webcrm.groups.toggle(group.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        void window.webcrm.groups.showMenu(group.id);
      }}
      className={`no-drag flex h-6 max-w-40 min-w-6 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium ${GROUP_STYLES[group.color].solid}`}
    >
      {group.name && <span className="truncate">{group.name}</span>}
      {(group.collapsed || !group.name) && <span className="tabular-nums opacity-90">{count}</span>}
    </button>
  );
}
