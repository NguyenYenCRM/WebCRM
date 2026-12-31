import type { Preferences } from '../../shared/settings';

/** Màu và cỡ giao diện nằm ở phần tử gốc, để mọi thành phần đổi theo mà không cần biết tới cài đặt. */
export function applyAppearance(prefs: Preferences): void {
  const root = document.documentElement;
  root.dataset['accent'] = prefs['appearance.accent'];
  root.style.fontSize = prefs['appearance.scale'] === '100' ? '' : `${prefs['appearance.scale']}%`;
}
