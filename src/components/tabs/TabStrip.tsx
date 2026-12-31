import { Plus } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { TabState } from '../../../shared/types';
import { useBrowserStore } from '../../stores/browser-store';
import { markTarget, savePage, targetAt } from '../bookmarks/bar-drop';
import { IconButton } from '../browser/IconButton';
import { TabItem } from './TabItem';

const DRAG_THRESHOLD = 6;

/** Vị trí mới của tab: số tab khác có tâm nằm bên trái con trỏ. */
function dropIndex(strip: HTMLElement, tabId: string, x: number): number {
  return [...strip.querySelectorAll<HTMLElement>('[data-tab-id]')].filter((el) => {
    if (el.dataset['tabId'] === tabId) return false;
    const { left, width } = el.getBoundingClientRect();
    return left + width / 2 < x;
  }).length;
}

export function TabStrip() {
  const { tabs, activeTabId } = useBrowserStore();
  const strip = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  useEffect(() => {
    strip.current?.querySelector(`[data-tab-id="${activeTabId}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activeTabId, tabs.length]);

  const startDrag = (event: PointerEvent<HTMLDivElement>, tab: TabState): void => {
    if (event.button !== 0) return;
    void window.webcrm.tabCommand('activate', tab.id);
    const { clientX: startX, clientY: startY } = event;
    const startIndex = tabs.findIndex((t) => t.id === tab.id);
    const canSave = /^https?:/.test(tab.url) && !tab.error;
    let moving = false;
    let lastIndex = -1;
    const end = new AbortController();
    const finish = (): void => {
      end.abort();
      setDraggingId(null);
      markTarget(null);
    };
    window.addEventListener('pointermove', (e) => {
      if (!moving && Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD) return;
      if (!moving) {
        moving = true;
        setDraggingId(tab.id);
      }
      // Trên thanh dấu trang: đánh dấu chỗ thả và trả tab về vị trí cũ.
      const target = canSave ? targetAt(e.clientX, e.clientY) : null;
      markTarget(target);
      const index = target ? startIndex : strip.current ? dropIndex(strip.current, tab.id, e.clientX) : -1;
      if (index >= 0 && index !== lastIndex) {
        lastIndex = index;
        void window.webcrm.moveTab(tab.id, index);
      }
    }, { signal: end.signal });
    window.addEventListener('pointerup', (e) => {
      const target = moving && canSave ? targetAt(e.clientX, e.clientY) : null;
      finish();
      if (target) savePage(tab, target);
    }, { signal: end.signal });
    window.addEventListener('pointercancel', finish, { signal: end.signal });
  };

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <div
        ref={strip}
        role="tablist"
        aria-label="Các tab đang mở"
        className="flex min-w-0 items-center gap-1 overflow-x-auto [flex:0_1_auto] [scrollbar-width:none]"
        style={{ width: `${tabs.reduce((sum, t) => sum + (t.pinned ? 2.5 : 14.25), 0)}rem` }}
        onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY; }}
      >
        {tabs.map((tab) => (
          <TabItem key={tab.id} tab={tab} active={tab.id === activeTabId} dragging={tab.id === draggingId} onPointerDown={startDrag} />
        ))}
      </div>
      <IconButton icon={Plus} label="Tab mới" onClick={() => void window.webcrm.command('new-tab')} />
    </div>
  );
}
