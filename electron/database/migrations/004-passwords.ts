import type { Migration } from './index';

/** Mật khẩu đã lưu. Cột sealed chỉ chứa dữ liệu đã được mã hóa bằng khóa của hệ điều hành. */
export const passwords: Migration = {
  version: 4,
  name: 'mật khẩu',
  sql: `
CREATE TABLE passwords (
  id         INTEGER PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  origin     TEXT NOT NULL,
  username   TEXT NOT NULL,
  sealed     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  used_at    INTEGER,
  UNIQUE (profile_id, origin, username)
) STRICT;

CREATE TABLE password_never (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  origin     TEXT NOT NULL,
  PRIMARY KEY (profile_id, origin)
) STRICT, WITHOUT ROWID;
`,
};
