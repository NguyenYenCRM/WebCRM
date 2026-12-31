import { useEffect } from 'react';

let openCount = 0;

/** Khi `open`, giao diện được vẽ đè lên trang web. Đếm để nhiều lớp phủ không tắt nhầm nhau. */
export function useOverlay(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    if (++openCount === 1) void window.webcrm.setOverlay(true);
    return () => {
      if (--openCount === 0) void window.webcrm.setOverlay(false);
    };
  }, [open]);
}
