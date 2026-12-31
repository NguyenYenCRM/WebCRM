/**
 * Nơi duy nhất nạp SQLite. Bản cho máy Mac cũ thay file này bằng electron/legacy/sqlite.ts (xem electron.vite.config.mts).
 * Đừng nạp thẳng 'node:sqlite' ở nơi khác: từ Node 24, công cụ build coi đó là module có sẵn và bỏ qua việc thay thế.
 */
export * from 'node:sqlite';
