import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchTouches, whenCalm } from '../../mobile/ui/src/calm';

const page = new EventTarget();
watchTouches(page as Document);
const fire = (type: string, x = 0, y = 0): void => { page.dispatchEvent(Object.assign(new Event(type), { touches: [{ clientX: x, clientY: y }] })); };
const log: string[] = [];
const ask = (name: string): void => whenCalm(() => log.push(name));

describe('giữ giao diện đứng yên trong lúc chạm', () => {
  beforeEach(() => { vi.useFakeTimers(); log.length = 0; });
  afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); });

  it('không chạm thì chạy ngay', () => {
    ask('a');
    expect(log).toEqual(['a']);
  });
  it('đang chạm thì đợi tới sau cú bấm, đúng thứ tự', () => {
    fire('touchstart');
    ask('a');
    fire('touchend');
    ask('b');
    vi.advanceTimersByTime(400);
    fire('click');
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1);
    ask('c');
    expect(log).toEqual(['a', 'b', 'c']);
  });
  it('không có cú bấm nào tới thì cũng không đợi mãi', () => {
    fire('touchstart');
    ask('a');
    fire('touchend');
    vi.advanceTimersByTime(700);
    expect(log).toEqual(['a']);
    fire('touchstart');
    ask('b');
    vi.advanceTimersByTime(1500);
    expect(log).toEqual(['a', 'b']);
  });
  it('kéo để cuộn hoặc hệ điều hành lấy cú chạm thì chạy tiếp ngay', () => {
    fire('touchstart', 5, 5);
    ask('a');
    fire('touchmove', 5, 9);
    expect(log).toEqual([]);
    fire('touchmove', 5, 40);
    expect(log).toEqual(['a']);
    fire('touchend');
    ask('b');
    fire('touchstart');
    ask('c');
    fire('touchcancel');
    expect(log).toEqual(['a', 'b', 'c']);
  });
  it('một việc hỏng không làm mất việc sau', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fire('touchstart');
    whenCalm(() => { throw new Error('hỏng'); });
    ask('b');
    fire('touchcancel');
    expect(log).toEqual(['b']);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});
