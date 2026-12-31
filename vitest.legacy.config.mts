import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

/** Chạy lại kiểm thử dữ liệu trên lớp thay thế node:sqlite của bản Mac cũ. */
export default defineConfig({
  resolve: { alias: { 'node:sqlite': resolve('electron/legacy/sqlite.ts') } },
  test: { include: ['tests/unit/data.test.ts'] }
});
