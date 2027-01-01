import { initial } from './001-initial';
import { siteIcons } from './002-site-icons';
import { sync } from './003-sync';
import { passwords } from './004-passwords';

export interface Migration {
  /** Tăng dần từ 1, lưu vào PRAGMA user_version. */
  version: number;
  name: string;
  sql: string;
}

/**
 * Chỉ thêm vào cuối. Không sửa migration đã phát hành, vì máy người dùng đã chạy nó rồi.
 * SQL nằm trong file .ts để Vite gộp vào bản build, không cần chép file .sql riêng.
 */
export const migrations: readonly Migration[] = [initial, siteIcons, sync, passwords];
