import type { Migration } from './index';

/** Biểu tượng website cho lịch sử và trang tab mới, mỗi website một dòng. */
export const siteIcons: Migration = {
  version: 2,
  name: 'biểu tượng website',
  sql: `
CREATE TABLE site_icons (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  host       TEXT NOT NULL,
  icon       TEXT NOT NULL,
  PRIMARY KEY (profile_id, host)
) STRICT;
`,
};
