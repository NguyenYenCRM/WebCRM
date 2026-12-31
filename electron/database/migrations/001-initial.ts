import type { Migration } from './index';

/**
 * Mọi bảng dữ liệu đều có profile_id và bị xóa theo hồ sơ (ON DELETE CASCADE).
 * Khóa ngoại kép (id, profile_id) khiến một dấu trang không thể nằm trong thư mục của hồ sơ khác.
 * Thời gian là mili giây từ 1970 (Date.now()).
 */
export const initial: Migration = {
  version: 1,
  name: 'initial',
  sql: `
CREATE TABLE profiles (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  avatar       TEXT,
  position     INTEGER NOT NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
) STRICT;

CREATE TABLE settings (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, key)
) STRICT, WITHOUT ROWID;

CREATE TABLE bookmark_folders (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  parent_id  INTEGER,
  kind       TEXT NOT NULL CHECK (kind IN ('bar', 'other', 'normal')),
  title      TEXT NOT NULL,
  position   INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (id, profile_id),
  CHECK ((kind = 'normal') = (parent_id IS NOT NULL)),
  FOREIGN KEY (parent_id, profile_id) REFERENCES bookmark_folders(id, profile_id) ON DELETE CASCADE
) STRICT;
CREATE UNIQUE INDEX bookmark_folders_root ON bookmark_folders(profile_id, kind) WHERE kind <> 'normal';
CREATE INDEX bookmark_folders_parent ON bookmark_folders(parent_id, position);

CREATE TABLE bookmarks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  folder_id   INTEGER NOT NULL,
  title       TEXT NOT NULL,
  url         TEXT NOT NULL,
  favicon_url TEXT,
  search_text TEXT NOT NULL,
  position    INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  FOREIGN KEY (folder_id, profile_id) REFERENCES bookmark_folders(id, profile_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX bookmarks_folder ON bookmarks(folder_id, position);
CREATE INDEX bookmarks_url ON bookmarks(profile_id, url);

-- Một dòng là một lần truy cập.
CREATE TABLE history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  host        TEXT NOT NULL,
  title       TEXT NOT NULL,
  favicon_url TEXT,
  search_text TEXT NOT NULL,
  visited_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX history_time ON history(profile_id, visited_at DESC, id DESC);
CREATE INDEX history_host ON history(profile_id, host);

CREATE TABLE downloads (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id     TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  url            TEXT NOT NULL,
  url_chain      TEXT NOT NULL,
  file_name      TEXT NOT NULL,
  save_path      TEXT NOT NULL,
  mime_type      TEXT NOT NULL,
  total_bytes    INTEGER NOT NULL,
  received_bytes INTEGER NOT NULL,
  state          TEXT NOT NULL
                 CHECK (state IN ('progressing', 'paused', 'completed', 'cancelled', 'interrupted')),
  etag           TEXT NOT NULL,
  last_modified  TEXT NOT NULL,
  started_at     INTEGER NOT NULL,
  finished_at    INTEGER
) STRICT;
CREATE INDEX downloads_time ON downloads(profile_id, started_at DESC, id DESC);

CREATE TABLE closed_tabs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  window_id  TEXT,
  tab_index  INTEGER NOT NULL,
  tab        TEXT NOT NULL,
  closed_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX closed_tabs_recent ON closed_tabs(profile_id, id DESC);

-- 'current' là phiên đang chạy, 'previous' là phiên trước đó, dùng để khôi phục.
CREATE TABLE session_metadata (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  slot       TEXT NOT NULL CHECK (slot IN ('current', 'previous')),
  started_at INTEGER NOT NULL,
  saved_at   INTEGER NOT NULL,
  clean_exit INTEGER NOT NULL CHECK (clean_exit IN (0, 1)),
  tab_count  INTEGER NOT NULL,
  windows    TEXT NOT NULL,
  PRIMARY KEY (profile_id, slot)
) STRICT, WITHOUT ROWID;

CREATE TABLE site_permissions (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  origin     TEXT NOT NULL,
  permission TEXT NOT NULL,
  decision   TEXT NOT NULL CHECK (decision IN ('allow', 'deny')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, origin, permission)
) STRICT, WITHOUT ROWID;

CREATE TABLE search_engines (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  builtin_key TEXT,
  name        TEXT NOT NULL,
  search_url  TEXT NOT NULL,
  suggest_url TEXT,
  is_default  INTEGER NOT NULL CHECK (is_default IN (0, 1)),
  position    INTEGER NOT NULL,
  UNIQUE (profile_id, name COLLATE NOCASE),
  UNIQUE (profile_id, builtin_key)
) STRICT;
CREATE UNIQUE INDEX search_engines_default ON search_engines(profile_id) WHERE is_default = 1;

CREATE TABLE new_tab_shortcuts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  url        TEXT NOT NULL,
  icon_url   TEXT,
  position   INTEGER NOT NULL,
  UNIQUE (profile_id, url)
) STRICT;
`,
};
