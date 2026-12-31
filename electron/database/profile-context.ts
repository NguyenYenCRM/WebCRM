import type { Database } from './db';

/** Mọi repository nhận ngữ cảnh này, nên không câu lệnh nào chạy được mà thiếu hồ sơ. */
export interface ProfileContext {
  readonly db: Database;
  readonly profileId: string;
  /** Đồng hồ, thay được khi kiểm thử. */
  readonly now: () => number;
}
