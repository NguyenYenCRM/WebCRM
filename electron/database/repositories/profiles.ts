import { randomUUID } from 'node:crypto';
import type { Database } from '../db';
import { DataError } from '../errors';
import * as check from '../validate';
import { seedBookmarkRoots } from './bookmarks';
import { seedSearchEngines } from './search-engines';

export const DEFAULT_PROFILE_ID = 'default';

export interface Profile {
  id: string;
  name: string;
  /** Khóa ảnh có sẵn hoặc ảnh data:, do giao diện quyết định. */
  avatar: string | null;
  /** Truyền cho session.fromPartition(); cookie và cache của hồ sơ nằm ở đây. */
  partition: string;
  createdAt: number;
  lastUsedAt: number;
}

interface Row {
  id: string;
  name: string;
  avatar: string | null;
  created_at: number;
  last_used_at: number;
}

const toProfile = (row: Row): Profile => ({
  id: row.id,
  name: row.name,
  avatar: row.avatar,
  partition: `persist:profile-${row.id}`,
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at,
});

const MAX_AVATAR = 500_000;

function avatarValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > MAX_AVATAR) {
    throw new DataError('VALIDATION', 'Ảnh đại diện không hợp lệ hoặc quá lớn.');
  }
  return value;
}

export class ProfilesRepository {
  readonly #db: Database;
  readonly #now: () => number;

  constructor(db: Database, now: () => number = Date.now) {
    this.#db = db;
    this.#now = now;
  }

  /** Lần chạy đầu tiên: tạo hồ sơ "default". */
  ensureDefault(name = 'Cá nhân'): Profile {
    return this.list()[0] ?? this.#insert(DEFAULT_PROFILE_ID, name, null);
  }

  list(): Profile[] {
    return this.#db.all<Row>('SELECT * FROM profiles ORDER BY position').map(toProfile);
  }

  get(id: string): Profile {
    const row = this.#db.get<Row>('SELECT * FROM profiles WHERE id = $id', {
      id: check.text(id, 'Mã hồ sơ'),
    });
    if (!row) throw new DataError('NOT_FOUND', 'Không tìm thấy hồ sơ.');
    return toProfile(row);
  }

  /** Hồ sơ dùng gần nhất, để mở khi khởi động. */
  lastUsed(): Profile {
    const row = this.#db.get<Row>('SELECT * FROM profiles ORDER BY last_used_at DESC, position LIMIT 1');
    return row ? toProfile(row) : this.ensureDefault();
  }

  create(input: { name: string; avatar?: string | null }): Profile {
    return this.#insert(randomUUID(), check.text(input.name, 'Tên hồ sơ', 100), avatarValue(input.avatar));
  }

  update(id: string, changes: { name?: string; avatar?: string | null }): Profile {
    const current = this.get(id);
    this.#db.run(
      'UPDATE profiles SET name = $name, avatar = $avatar, updated_at = $now WHERE id = $id',
      {
        id: current.id,
        name: changes.name === undefined ? current.name : check.text(changes.name, 'Tên hồ sơ', 100),
        avatar: changes.avatar === undefined ? current.avatar : avatarValue(changes.avatar),
        now: this.#now(),
      },
    );
    return this.get(id);
  }

  touch(id: string): void {
    this.#db.run('UPDATE profiles SET last_used_at = $now WHERE id = $id', { id, now: this.#now() });
  }

  /**
   * Xóa hồ sơ cùng toàn bộ dữ liệu SQLite của nó. Nơi gọi còn phải xóa cookie và cache:
   * session.fromPartition(profile.partition).clearStorageData() và clearCache().
   */
  delete(id: string): Profile {
    const profile = this.#db.transaction(() => {
      const target = this.get(id);
      if (this.list().length === 1) {
        throw new DataError('CONFLICT', 'Phải còn ít nhất một hồ sơ.');
      }
      this.#db.run('DELETE FROM profiles WHERE id = $id', { id });
      return target;
    });
    this.#db.flushDeleted();
    return profile;
  }

  /** Dùng cho kho dữ liệu trong bộ nhớ của cửa sổ ẩn danh. */
  mirror(profile: Profile): void {
    this.#insert(profile.id, profile.name, null);
  }

  #insert(id: string, name: string, avatar: string | null): Profile {
    const now = this.#now();
    return this.#db.transaction(() => {
      this.#db.run(
        `INSERT INTO profiles (id, name, avatar, position, created_at, updated_at, last_used_at)
         VALUES ($id, $name, $avatar,
                 (SELECT COALESCE(MAX(position) + 1, 0) FROM profiles), $now, $now, $now)`,
        { id, name, avatar, now },
      );
      seedBookmarkRoots(this.#db, id, now);
      seedSearchEngines(this.#db, id);
      return this.get(id);
    });
  }
}
