import { useEffect, type RefObject } from 'react';

/** Báo cho main biết khung phía trên và các bảng hai bên chiếm bao nhiêu, để đặt trang web vào phần còn lại. */
export function useContentInsets(chrome: RefObject<HTMLElement | null>, left: number, right: number): void {
  useEffect(() => {
    const element = chrome.current;
    if (!element) return;
    const report = (): void => {
      const top = Math.round(element.getBoundingClientRect().height);
      void window.webcrm.setInsets({ top, left, right, bottom: 0 });
    };
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [chrome, left, right]);
}
