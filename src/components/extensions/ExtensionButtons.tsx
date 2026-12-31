import { Plus, Puzzle } from 'lucide-react';
import type { Anchor, ToolbarExtension } from '../../../shared/extensions';
import { useBrowserStore } from '../../stores/browser-store';
import { startInstall } from '../../stores/extension-install';
import { ExtensionIcon } from './ExtensionIcon';

const MAX_SHOWN = 5;
const BUTTON = 'no-drag relative grid size-8 shrink-0 place-items-center rounded-lg text-slate-700 hover:bg-blue-600/10 active:bg-blue-600/20 dark:text-slate-200 dark:hover:bg-white/10';

function anchorOf(element: Element): Anchor {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/** Nút của từng tiện ích và nút mảnh ghép. Cửa sổ riêng tư không có tiện ích nào nên không hiện gì. */
export function ExtensionButtons() {
  const { items, offer } = useBrowserStore((s) => s.extensions);
  const isPrivate = useBrowserStore((s) => s.isPrivate);
  if (isPrivate) return null;
  return (
    <>
      {offer && (
        <button
          type="button"
          onClick={() => void startInstall(() => window.webcrm.extensions.prepare('store', offer))}
          className="no-drag flex h-8 shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-xs font-medium text-white hover:bg-blue-700"
        >
          <Plus className="size-4" aria-hidden />Thêm vào WebCRM
        </button>
      )}
      {items.filter((i) => i.pinned).slice(0, MAX_SHOWN).map((item) => <ExtensionButton key={item.id} item={item} />)}
      {items.length > 0 && (
        <button type="button" title="Tiện ích" aria-label="Tiện ích" className={BUTTON} onClick={(e) => void window.webcrm.extensions.showMenu(null, anchorOf(e.currentTarget))}>
          <Puzzle className="size-[1.125rem]" aria-hidden />
        </button>
      )}
    </>
  );
}

function ExtensionButton({ item }: { item: ToolbarExtension }) {
  return (
    <button
      type="button"
      title={item.title}
      aria-label={item.badge ? `${item.title}: ${item.badge}` : item.title}
      className={BUTTON}
      onClick={(e) => void window.webcrm.extensions.activate(item.id, anchorOf(e.currentTarget))}
      onContextMenu={(e) => {
        e.preventDefault();
        void window.webcrm.extensions.showMenu(item.id, anchorOf(e.currentTarget));
      }}
    >
      <ExtensionIcon icon={item.icon} className="size-[1.125rem]" />
      {item.badge && (
        <span style={{ backgroundColor: item.badgeColor ?? '#475569' }} className="absolute right-0 bottom-0 max-w-full truncate rounded px-0.5 text-[0.5625rem] leading-3 font-semibold text-white">
          {item.badge}
        </span>
      )}
    </button>
  );
}
