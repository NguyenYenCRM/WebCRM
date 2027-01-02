/**
 * iPhone, iPad: nếu có thứ mới hiện ra trong lúc ngón tay đang chạm, WebKit coi cú chạm là "rê chuột" và bỏ luôn cú bấm.
 * Vì vậy câu trả lời và sự kiện từ phần chạy trên máy (tin, hình, tiến độ tải) được giữ lại tới khi cú chạm xong.
 */
/** Từ lúc nhấc tay tới lúc WebKit gửi cú bấm có khi mất vài trăm phần nghìn giây. */
const AFTER_TOUCH_MS = 700;
/** Chạm lâu hơn thế này không còn là một cú bấm. */
const LONGEST_TAP_MS = 1500;
const MOVED_PX = 10;

let held = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let start = { x: 0, y: 0 };
const queue: (() => void)[] = [];

function release(): void {
  clearTimeout(timer);
  held = false;
  for (const work of queue.splice(0)) {
    try { work(); } catch (error) { console.error('[webcrm]', error); }
  }
}
function hold(ms: number): void {
  clearTimeout(timer);
  held = true;
  timer = setTimeout(release, ms);
}

/** Chạy ngay, hoặc đợi cú chạm đang diễn ra xong. Luôn giữ đúng thứ tự. */
export function whenCalm(work: () => void): void {
  if (held) queue.push(work);
  else work();
}

export function watchTouches(target: Document): void {
  const on = <K extends keyof DocumentEventMap>(type: K, run: (event: DocumentEventMap[K]) => void): void => target.addEventListener(type, run, { capture: true, passive: true });
  on('touchstart', ({ touches }) => {
    start = { x: touches[0]?.clientX ?? 0, y: touches[0]?.clientY ?? 0 };
    hold(LONGEST_TAP_MS);
  });
  on('touchmove', ({ touches }) => {
    if (held && Math.hypot((touches[0]?.clientX ?? 0) - start.x, (touches[0]?.clientY ?? 0) - start.y) > MOVED_PX) release();
  });
  on('touchend', () => { if (held) hold(AFTER_TOUCH_MS); });
  on('touchcancel', release);
  // Cú bấm đã tới nơi: để phần xử lý nó chạy xong rồi mới đổi trang.
  on('click', () => { if (held) hold(0); });
}
