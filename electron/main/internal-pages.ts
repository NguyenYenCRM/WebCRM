import type { InternalPage } from '../../shared/types';

export const NEW_TAB_URL = 'webcrm://newtab/';
export const SETTINGS_URL = 'webcrm://settings/';

/**
 * Trang nội bộ có địa chỉ và lịch sử Back/Forward như mọi trang, nhưng nội dung do giao diện vẽ:
 * dữ liệu của người dùng không bao giờ đi vào session dùng chung với website.
 */
export function internalPage(url: string): InternalPage | null {
  if (url === '' || url === NEW_TAB_URL) return 'newtab';
  return url === SETTINGS_URL ? 'settings' : null;
}

export const INTERNAL_TITLES: Record<InternalPage, string> = { newtab: 'Tab mới', settings: 'Cài đặt' };
