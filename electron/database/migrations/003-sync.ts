import type { Migration } from './index';

/** Sổ ghi nhớ của việc đồng bộ: mục nào trên máy ứng với mục nào trong tài khoản. */
export const sync: Migration = {
  version: 3,
  name: 'đồng bộ',
  sql: `
CREATE TABLE sync_state (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  account    TEXT NOT NULL,
  cursor     INTEGER NOT NULL
) STRICT;

CREATE TABLE sync_items (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  id         TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('folder', 'bookmark')),
  local_id   INTEGER,
  seq        INTEGER NOT NULL,
  base       TEXT,
  seen       TEXT,
  PRIMARY KEY (profile_id, id)
) STRICT, WITHOUT ROWID;
`,
};
