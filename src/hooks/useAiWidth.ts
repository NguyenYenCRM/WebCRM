import { useEffect, useSyncExternalStore } from 'react';
import { AI_WIDTH } from '../../shared/settings';
import { PANEL_REM, WIDE_PANEL_REM } from '../components/sidebar/PanelParts';
import { SIDEBAR_REM } from '../components/sidebar/Sidebar';
import { usePanelStore } from '../stores/panel-store';
import { usePreference } from '../stores/preferences';

/** Chỗ tối thiểu luôn chừa cho trang web. */
const PAGE_MIN = 240;

const onResize = (listener: () => void): (() => void) => {
  window.addEventListener('resize', listener);
  return () => window.removeEventListener('resize', listener);
};

/** Độ rộng của bảng trợ lý AI, tính bằng px: theo mép vừa kéo, rồi tới lựa chọn đã nhớ, rồi tới mức mặc định. */
export function useAiWidth(): { width: number; min: number; max: number } {
  const wide = usePanelStore((s) => s.wide);
  const dragged = usePanelStore((s) => s.aiWidth);
  const saved = usePreference('ai.width');
  const sidebar = usePreference('sidebar.show');
  const rem = 16 * Number(usePreference('appearance.scale')) / 100;
  const room = useSyncExternalStore(onResize, () => window.innerWidth);
  // Độ rộng mới đã được lưu, hoặc đổi ở cửa sổ khác: từ đây theo lựa chọn đã nhớ.
  useEffect(() => usePanelStore.setState({ aiWidth: null }), [saved]);
  const max = Math.max(AI_WIDTH.min, Math.min(AI_WIDTH.max, Math.round(room - PAGE_MIN - (sidebar ? SIDEBAR_REM * rem : 0))));
  const wanted = dragged ?? (saved ? Number(saved) : Math.round(rem * (wide ? WIDE_PANEL_REM : PANEL_REM)));
  return { width: Math.min(max, Math.max(AI_WIDTH.min, wanted)), min: AI_WIDTH.min, max };
}
