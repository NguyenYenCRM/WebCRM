import type { Input } from 'electron';

export type ShortcutAction =
  | { type: 'new-tab' | 'new-window' | 'close-tab' | 'restore-tab' | 'focus-address' | 'reload' | 'hard-reload'
      | 'edit-bookmark' | 'new-private-window' | 'open-find' | 'find-next' | 'find-previous' | 'open-settings' | 'zoom-in' | 'zoom-out' | 'zoom-reset'
      | 'print' | 'open-pdf' | 'view-source' | 'toggle-dev-tools' | 'toggle-fullscreen' | 'open-clear-data' | 'panel-bookmarks' | 'panel-history' | 'panel-downloads' | 'panel-ai' | 'toggle-bookmarks-bar'
      | 'search-tabs' | 'toggle-reader' | 'screenshot-visible'
      | 'back' | 'forward' | 'home' | 'next-tab' | 'previous-tab' }
  | { type: 'tab-number'; number: number };

type KeyInput = Pick<Input, 'type' | 'key' | 'code' | 'control' | 'meta' | 'shift' | 'alt'>;

/**
 * Đổi phím bấm thành hành động. macOS dùng Cmd, Windows/Linux dùng Ctrl.
 * Riêng chuyển tab dùng Ctrl+Tab ở mọi hệ máy, vì Cmd+Tab là phím chuyển ứng dụng của macOS.
 */
export function matchShortcut(input: KeyInput, platform: NodeJS.Platform): ShortcutAction | null {
  if (input.type !== 'keyDown') return null;
  const mac = platform === 'darwin';
  const key = input.key.toLowerCase();

  if (input.control && !input.meta && !input.alt && key === 'tab') {
    return { type: input.shift ? 'previous-tab' : 'next-tab' };
  }
  if (!mac) {
    if (input.alt && !input.control && !input.meta && !input.shift) {
      if (key === 'arrowleft') return { type: 'back' };
      if (key === 'arrowright') return { type: 'forward' };
      if (key === 'home') return { type: 'home' };
    }
    if (key === 'f5' && !input.alt) return { type: input.control || input.shift ? 'hard-reload' : 'reload' };
  }

  if (key === 'f12' && !mac) return { type: 'toggle-dev-tools' };
  if (key === 'f9' && !mac && !input.control && !input.alt && !input.shift) return { type: 'toggle-reader' };
  if (key === 'f11' && !mac && !input.control && !input.alt) return { type: 'toggle-fullscreen' };
  if (key === 'f3' && !input.control && !input.alt && !input.meta) return { type: input.shift ? 'find-previous' : 'find-next' };
  if (mac && input.meta && input.control && input.code === 'KeyF') return { type: 'toggle-fullscreen' };
  if (mac && input.meta && input.alt && input.code === 'KeyI') return { type: 'toggle-dev-tools' };
  if (mac && input.meta && input.alt && input.code === 'KeyR') return { type: 'toggle-reader' };
  if (mac && input.meta && input.alt && input.code === 'KeyU') return { type: 'view-source' };

  const mod = mac ? input.meta && !input.control : input.control && !input.meta;
  if (!mod || input.alt) return null;
  // Dùng `code` khi có, để phím tắt không đổi theo bộ gõ tiếng Việt.
  const letter = /^Key([A-Z])$/.exec(input.code)?.[1]?.toLowerCase() ?? key;
  // Phím + nằm chung với = nên nhận cả khi có và không có Shift; bàn phím số cũng dùng được.
  if (key === '+' || key === '=') return { type: 'zoom-in' };
  if (key === '-' || key === '_') return { type: 'zoom-out' };
  if (input.shift) {
    if (letter === 'g') return { type: 'find-previous' };
    if (letter === 'i' && !mac) return { type: 'toggle-dev-tools' };
    if (letter === 't') return { type: 'restore-tab' };
    if (letter === 'r') return { type: 'hard-reload' };
    if (letter === 'n') return { type: 'new-private-window' };
    if (key === 'delete' || (mac && key === 'backspace')) return { type: 'open-clear-data' };
    if (letter === 'o') return { type: 'panel-bookmarks' };
    if (letter === 'y') return { type: 'panel-ai' };
    if (letter === 'a') return { type: 'search-tabs' };
    if (letter === 's') return { type: 'screenshot-visible' };
    if (letter === 'b') return { type: 'toggle-bookmarks-bar' };
    return null;
  }
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(input.code)?.[1];
  if (digit) return { type: 'tab-number', number: Number(digit) };
  if (/^(?:Digit|Numpad)0$/.test(input.code)) return { type: 'zoom-reset' };
  switch (letter) {
    case 'f': return { type: 'open-find' };
    case 'g': return { type: 'find-next' };
    case 'o': return { type: 'open-pdf' };
    case 'p': return { type: 'print' };
    case 'u': return mac ? null : { type: 'view-source' };
    case ',': return { type: 'open-settings' };
    case 't': return { type: 'new-tab' };
    case 'n': return { type: 'new-window' };
    case 'w': return { type: 'close-tab' };
    case 'l': return { type: 'focus-address' };
    case 'd': return { type: 'edit-bookmark' };
    case 'j': return { type: 'panel-downloads' };
    // Cmd+H là phím ẩn ứng dụng của macOS, nên trên Mac dùng Cmd+Y như Chrome.
    case 'h': return mac ? null : { type: 'panel-history' };
    case 'y': return mac ? { type: 'panel-history' } : null;
    case 'r': return { type: 'reload' };
    case '[': return mac ? { type: 'back' } : null;
    case ']': return mac ? { type: 'forward' } : null;
    default: return null;
  }
}
