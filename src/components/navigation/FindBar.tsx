import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useActiveTab } from '../../stores/browser-store';
import { IconButton } from '../browser/IconButton';

/** Nằm trong khung trình duyệt: trang web dời xuống một chút, kết quả không bị che. */
export function FindBar() {
  const tab = useActiveTab();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const { find, command } = window.webcrm;
  const available = Boolean(tab && !tab.page && !tab.error);
  const result = tab?.find ?? null;

  const step = useCallback((forward: boolean): void => {
    if (text) void window.webcrm.find.run(text, { forward, fresh: result === null });
  }, [text, result]);

  useEffect(() => window.webcrm.onUiEvent((event) => {
    if (!available || !['open-find', 'find-next', 'find-previous'].includes(event)) return;
    setOpen(true);
    if (event !== 'open-find') step(event === 'find-next');
    requestAnimationFrame(() => {
      input.current?.focus();
      if (event === 'open-find') input.current?.select();
    });
  }), [available, step]);
  // Mỗi tab có lượt tìm riêng: sang tab khác thì thôi tìm.
  useEffect(() => {
    setOpen(false);
    void window.webcrm.find.stop();
  }, [tab?.id]);

  if (!open || !available) return null;
  const close = (): void => {
    setOpen(false);
    void find.stop();
    void command('focus-page');
  };
  const missing = Boolean(text) && result?.matches === 0;
  return (
    <div role="search" aria-label="Tìm trong trang" className="flex h-11 items-center gap-1 border-t border-blue-900/10 px-3 dark:border-white/10">
      <input
        ref={input}
        aria-label="Nội dung cần tìm"
        placeholder="Tìm trong trang"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          void find.run(e.target.value, { forward: true, fresh: true });
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') step(!e.shiftKey);
          else if (e.key === 'Escape') close();
        }}
        className="glass h-8 w-72 min-w-0 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none select-text focus:border-blue-500 dark:border-slate-600 dark:text-slate-100"
      />
      <span role="status" className={`min-w-24 px-2 text-xs tabular-nums ${missing ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-300'}`}>
        {text && result ? (missing ? 'Không tìm thấy' : `${result.active} / ${result.matches}`) : ''}
      </span>
      <IconButton icon={ChevronUp} label="Kết quả trước" disabled={!result?.matches} onClick={() => step(false)} />
      <IconButton icon={ChevronDown} label="Kết quả sau" disabled={!result?.matches} onClick={() => step(true)} />
      <IconButton icon={X} label="Đóng tìm kiếm" onClick={close} />
    </div>
  );
}
