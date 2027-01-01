import { Bookmark, BookOpenText, Clock, Globe, Lock, Search, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Suggestion } from '../../../shared/types';
import { displayUrl } from '../../utils/display-url';
import { useOverlay } from '../../hooks/useOverlay';
import { SiteInfo } from '../privacy/SiteInfo';
import { TranslateButton } from '../translate/TranslateBar';
import { BookmarkStar } from '../bookmarks/BookmarkStar';
import { writePage } from '../bookmarks/bar-drop';
import { useActiveTab } from '../../stores/browser-store';

const SUGGEST_DELAY_MS = 120;
/** Mạng chậm hơn mức này thì hiện trước dữ liệu trên máy, rồi bổ sung khi mạng trả lời. */
const LOCAL_FIRST_MS = 200;
const ICONS = { url: Globe, search: Search, history: Clock, bookmark: Bookmark };

export function AddressBar() {
  const tab = useActiveTab();
  const url = tab?.url ?? '';
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [selected, setSelected] = useState(-1);
  const request = useRef(0);
  const selectAll = useRef(false);
  const justFocused = useRef(false);

  const [siteInfo, setSiteInfo] = useState(false);
  const isSite = /^https?:/.test(url) && !tab?.error;
  const closeSiteInfo = useCallback((): void => {
    setSiteInfo(false);
    void window.webcrm.command('focus-page');
  }, []);
  useEffect(() => setSiteInfo(false), [tab?.id]);

  const open = focused && suggestions.length > 0;
  useOverlay(open);

  const closeSuggestions = useCallback((): void => {
    request.current++;
    setSuggestions([]);
    setSelected(-1);
  }, []);

  const reset = useCallback((): void => {
    setDraft(null);
    closeSuggestions();
  }, [closeSuggestions]);

  useEffect(reset, [tab?.id, reset]);

  // Bôi đen ngay trong lượt vẽ, không hẹn giờ: hẹn giờ sẽ xóa mất ký tự đầu của người gõ nhanh.
  useLayoutEffect(() => {
    if (!selectAll.current) return;
    selectAll.current = false;
    input.current?.select();
  });

  useEffect(() => window.webcrm.onUiEvent((event) => {
    if (event === 'reset-address') return reset();
    if (event !== 'focus-address') return;
    input.current?.focus();
    input.current?.select();
  }), [reset]);

  const change = (value: string): void => {
    setDraft(value);
    setSelected(-1);
    const id = ++request.current;
    if (!value.trim()) return setSuggestions([]);
    setTimeout(() => {
      if (id !== request.current) return;
      let complete = false;
      const show = (list: Suggestion[]): void => {
        if (id === request.current) setSuggestions(list);
      };
      setTimeout(() => {
        if (complete || id !== request.current) return;
        void window.webcrm.suggest(value, false).then((list) => complete || show(list));
      }, LOCAL_FIRST_MS);
      void window.webcrm.suggest(value).then((list) => {
        complete = true;
        show(list);
      });
    }, SUGGEST_DELAY_MS);
  };

  const go = (value: string, newTab: boolean): void => {
    if (!value.trim()) return;
    reset();
    input.current?.blur();
    void window.webcrm.navigate(value, newTab);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    // Enter trong lúc bộ gõ tiếng Việt đang ghép chữ chỉ để chốt chữ.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      go(suggestions[selected]?.value ?? draft ?? url, e.altKey);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (draft === null && !open) void window.webcrm.command('focus-page');
      selectAll.current = true;
      reset();
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && open) {
      e.preventDefault();
      const count = suggestions.length + 1;
      setSelected((s) => ((s + 1 + (e.key === 'ArrowDown' ? 1 : -1) + count) % count) - 1);
    }
  };

  const chosen = suggestions[selected];
  const shown = chosen ? (chosen.kind === 'search' ? chosen.text : chosen.value) : draft ?? (focused ? url : displayUrl(url));
  const insecure = url.startsWith('http://');
  const StatusIcon = tab?.error ? TriangleAlert : url.startsWith('https://') ? Lock : insecure ? TriangleAlert : Search;

  return (
    <div className="no-drag relative mx-auto max-w-2xl min-w-0 flex-1">
      <div className={`glass flex h-9 items-center gap-2 rounded-full border px-3.5 ${focused ? 'border-blue-500 ring-2 ring-blue-500/25' : 'border-white/70 dark:border-white/10'}`}>
        <button
          type="button"
          title={isSite ? 'Bấm để xem thông tin trang web, kéo xuống thanh dấu trang để lưu' : undefined}
          aria-label={tab?.error ? 'Trang bị lỗi' : insecure ? 'Kết nối không được mã hóa' : url ? 'Kết nối được mã hóa' : 'Tìm kiếm'}
          disabled={!isSite}
          draggable={isSite}
          onDragStart={(e) => tab && writePage(e.dataTransfer, tab)}
          onClick={() => setSiteInfo(true)}
          className={`-ml-2 grid size-7 shrink-0 place-items-center rounded-full enabled:hover:bg-blue-600/10 ${insecure || tab?.error ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}`}
        >
          <StatusIcon className="size-4" aria-hidden />
        </button>
        {insecure && !focused && <span className="shrink-0 text-xs text-amber-700 dark:text-amber-400">Không bảo mật</span>}
        <input
          ref={input}
          role="combobox"
          aria-label="Thanh địa chỉ"
          aria-expanded={open}
          aria-controls="address-suggestions"
          aria-activedescendant={selected >= 0 ? `suggestion-${selected}` : undefined}
          placeholder="Tìm kiếm hoặc nhập địa chỉ"
          spellCheck={false}
          autoComplete="off"
          value={shown}
          onChange={(e) => change(e.target.value)}
          onFocus={() => {
            selectAll.current = true;
            justFocused.current = true;
            setFocused(true);
          }}
          onMouseUp={(e) => {
            // Lần bấm đầu chọn cả địa chỉ; không để thao tác nhả chuột bỏ chọn, trừ khi người dùng tự quét chọn.
            const { selectionStart, selectionEnd } = e.currentTarget;
            if (justFocused.current && selectionStart === selectionEnd) e.currentTarget.select();
            justFocused.current = false;
          }}
          onDragStart={(e) => {
            // Kéo cả địa chỉ đang bôi đen cũng là kéo trang.
            const { selectionStart, selectionEnd, value } = e.currentTarget;
            if (tab && isSite && value === url && selectionStart === 0 && selectionEnd === value.length) writePage(e.dataTransfer, tab);
          }}
          onBlur={() => {
            setFocused(false);
            closeSuggestions();
          }}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none select-text placeholder:text-slate-500 dark:text-slate-100 dark:placeholder:text-slate-400"
        />
        {tab && !tab.page && tab.zoom !== 100 && (
          <button type="button" title="Đưa về 100%" aria-label={`Thu phóng ${tab.zoom}%, bấm để về 100%`} onClick={() => void window.webcrm.command('zoom-reset')} className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-slate-600 tabular-nums hover:bg-blue-600/10 dark:text-slate-300">
            {tab.zoom}%
          </button>
        )}
        <TranslateButton />
        {isSite && (
          <button type="button" title={tab?.reader ? 'Thoát chế độ đọc' : 'Chế độ đọc: chỉ còn bài viết, có thể đọc to'} aria-label="Chế độ đọc" aria-pressed={tab?.reader ?? false} onClick={() => void window.webcrm.command('toggle-reader')} className={`grid size-7 shrink-0 place-items-center rounded-full hover:bg-blue-600/10 ${tab?.reader ? 'text-blue-600 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300'}`}>
            <BookOpenText className="size-4" aria-hidden />
          </button>
        )}
        <BookmarkStar />
      </div>
      {siteInfo && isSite && <SiteInfo key={url} url={url} onClose={closeSiteInfo} />}
      {open && (
        <ul id="address-suggestions" role="listbox" className="absolute inset-x-0 top-11 z-20 max-h-[calc(100vh-7rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white/95 py-2 shadow-xl backdrop-blur-xl dark:border-white/10 dark:bg-slate-800/95">
          {suggestions.map((s, i) => {
            const Icon = ICONS[s.kind];
            return (
              <li
                key={`${s.kind}:${s.value}`}
                id={`suggestion-${i}`}
                role="option"
                aria-selected={i === selected}
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (e.button <= 1) go(s.value, e.button === 1);
                }}
                className={`flex h-9 items-center gap-3 px-4 text-sm text-slate-800 dark:text-slate-100 ${i === selected ? 'bg-blue-600/15 dark:bg-blue-400/20' : 'hover:bg-slate-500/10'}`}
              >
                <Icon className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />
                <span className="truncate">{s.text}</span>
                {s.detail && <span className="min-w-0 shrink-[2] truncate text-xs text-blue-700 dark:text-blue-300">{s.detail}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
