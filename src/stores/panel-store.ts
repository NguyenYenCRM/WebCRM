import { create } from 'zustand';
import type { NodeRef } from '../../shared/library';
import type { Panel } from '../../shared/types';

interface PanelState {
  panel: Panel | null;
  /** Bảng trợ lý đang chứa một trang AI nên cần rộng hơn. */
  wide: boolean;
  /** Độ rộng bảng trợ lý đang được kéo, chưa kịp lưu. */
  aiWidth: number | null;
  /** Mục cần mở sẵn khung sửa trong bảng dấu trang. */
  editing: NodeRef | null;
}

export const usePanelStore = create<PanelState>(() => ({ panel: null, wide: false, aiWidth: null, editing: null }));

export function showPanel(panel: Panel | null): void {
  usePanelStore.setState({ panel, editing: null });
  if (!panel) void window.webcrm.command('focus-page');
}
export const togglePanel = (panel: Panel): void => showPanel(usePanelStore.getState().panel === panel ? null : panel);
export const editNode = (node: NodeRef | null): void =>
  usePanelStore.setState((s) => ({ panel: node ? 'bookmarks' : s.panel, editing: node }));

export function connectPanelStore(): () => void {
  return window.webcrm.onUiEvent((event) => {
    if (event === 'panel-bookmarks') togglePanel('bookmarks');
    else if (event === 'panel-history') togglePanel('history');
    else if (event === 'panel-downloads') togglePanel('downloads');
    else if (event === 'panel-ai') togglePanel('ai');
    else if (event === 'show-ai') showPanel('ai');
    else if (event.startsWith('edit-node:')) {
      const [, type, id] = event.split(':');
      editNode({ type: type as NodeRef['type'], id: Number(id) });
    }
  });
}
