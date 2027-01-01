import { version } from '../package.json';

/**
 * Google đòi trình duyệt xưng đúng tên ở trang đăng nhập và không mang User-Agent của trình duyệt khác.
 * Ở các website còn lại WebCRM giữ User-Agent của Chromium, vì nhiều nơi từ chối cái tên họ chưa biết.
 */
export const IDENTIFY_HOST = 'accounts.google.com';
const OWN_NAME = `WebCRM/${version}`;
export const withOwnName = (userAgent: string): string => (userAgent.includes(OWN_NAME) ? userAgent : `${userAgent} ${OWN_NAME}`);
