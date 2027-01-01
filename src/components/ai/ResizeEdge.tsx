import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useAiWidth } from '../../hooks/useAiWidth';
import { useOverlay } from '../../hooks/useOverlay';
import { usePanelStore } from '../../stores/panel-store';
import { setPreference } from '../../stores/preferences';

const STEP = 24;

/** Mép trái của bảng trợ lý: kéo để rộng ra hoặc thu vào, bấm đúp để về mức mặc định. */
export function ResizeEdge() {
  const { width, min, max } = useAiWidth();
  const [from, setFrom] = useState<{ x: number; width: number } | null>(null);
  // Hai bên mép là trang web nằm trên giao diện; đưa giao diện lên trên thì chuột đi tới đâu mép cũng nhận được.
  useOverlay(from !== null);

  const show = (next: number): number => {
    const aiWidth = Math.round(Math.min(max, Math.max(min, next)));
    usePanelStore.setState({ aiWidth });
    return aiWidth;
  };
  const save = (next: number): void => void setPreference('ai.width', String(show(next)));
  const onDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setFrom({ x: event.clientX, width });
  };
  /** Thả chuột, hoặc hệ điều hành ngắt giữa chừng: giữ độ rộng đang thấy. */
  const onEnd = (): void => {
    if (!from) return;
    setFrom(null);
    if (usePanelStore.getState().aiWidth !== null) save(width);
  };
  const onKey = (event: KeyboardEvent): void => {
    const next = { ArrowLeft: width + STEP, ArrowRight: width - STEP, Home: min, End: max }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    save(next);
  };
  return (
    <div
      role="separator" aria-orientation="vertical" aria-label="Kéo để đổi độ rộng trợ lý AI" title="Kéo để đổi độ rộng, bấm đúp để về mặc định"
      aria-valuenow={width} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      onPointerDown={onDown} onLostPointerCapture={onEnd}
      onPointerMove={(event) => { if (from) show(from.width + from.x - event.clientX); }}
      onDoubleClick={() => { usePanelStore.setState({ aiWidth: null }); void setPreference('ai.width', ''); }}
      onKeyDown={onKey}
      className={`group flex w-2 shrink-0 cursor-ew-resize touch-none items-center justify-center border-l border-slate-200 outline-none hover:bg-blue-600/20 focus-visible:bg-blue-600/30 dark:border-white/10 ${from ? 'bg-blue-100 dark:bg-slate-700' : 'bg-slate-50 dark:bg-slate-900'}`}
    >
      <span className="h-10 w-1 rounded-full bg-slate-400 group-hover:bg-blue-600 dark:bg-slate-500 dark:group-hover:bg-blue-400" />
    </div>
  );
}
