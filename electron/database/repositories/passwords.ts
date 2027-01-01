import { DataError } from '../errors';
import type { ProfileContext } from '../profile-context';
import * as check from '../validate';

/** `sealed` là mật khẩu đã mã hóa; lớp dữ liệu không bao giờ thấy mật khẩu thật. */
export interface PasswordRecord {
  id: number;
  origin: string;
  username: string;
  sealed: string;
  createdAt: number;
  updatedAt: number;
  usedAt: number | null;
}

const COLUMNS = 'id, origin, username, sealed, created_at AS createdAt, updated_at AS updatedAt, used_at AS usedAt';
const MAX_SEALED = 20_000;

export class PasswordsRepository {
  readonly #ctx: ProfileContext;

  constructor(ctx: ProfileContext) {
    this.#ctx = ctx;
  }

  list(): PasswordRecord[] {
    return this.#ctx.db.all<PasswordRecord>(
      `SELECT ${COLUMNS} FROM passwords WHERE profile_id = $profile ORDER BY COALESCE(used_at, updated_at) DESC, id`,
      { profile: this.#ctx.profileId },
    );
  }

  get(id: number): PasswordRecord {
    const row = this.#ctx.db.get<PasswordRecord>(
      `SELECT ${COLUMNS} FROM passwords WHERE profile_id = $profile AND id = $id`,
      { profile: this.#ctx.profileId, id: check.integer(id, 'Mã mật khẩu', 1) },
    );
    if (!row) throw new DataError('NOT_FOUND', 'Không tìm thấy mật khẩu này.');
    return row;
  }

  find(site: string, username: string): PasswordRecord | null {
    return this.#ctx.db.get<PasswordRecord>(
      `SELECT ${COLUMNS} FROM passwords WHERE profile_id = $profile AND origin = $origin AND username = $username`,
      { profile: this.#ctx.profileId, origin: check.origin(site), username: check.looseText(username, 500) },
    ) ?? null;
  }

  add(input: { origin: string; username: string; sealed: string }): PasswordRecord {
    const origin = check.origin(input.origin);
    const username = check.looseText(input.username, 500);
    if (this.find(origin, username)) throw taken();
    const { id } = this.#ctx.db.run(
      `INSERT INTO passwords (profile_id, origin, username, sealed, created_at, updated_at)
       VALUES ($profile, $origin, $username, $sealed, $now, $now)`,
      { profile: this.#ctx.profileId, origin, username, sealed: sealedText(input.sealed), now: this.#ctx.now() },
    );
    return this.get(id);
  }

  update(id: number, changes: { origin?: string; username?: string; sealed?: string }): PasswordRecord {
    const current = this.get(id);
    const origin = changes.origin === undefined ? current.origin : check.origin(changes.origin);
    const username = changes.username === undefined ? current.username : check.looseText(changes.username, 500);
    const other = this.find(origin, username);
    if (other && other.id !== id) throw taken();
    this.#ctx.db.run(
      `UPDATE passwords SET origin = $origin, username = $username, sealed = $sealed, updated_at = $now
       WHERE profile_id = $profile AND id = $id`,
      {
        profile: this.#ctx.profileId, id, origin, username,
        sealed: changes.sealed === undefined ? current.sealed : sealedText(changes.sealed), now: this.#ctx.now(),
      },
    );
    return this.get(id);
  }

  touch(id: number): void {
    this.#ctx.db.run('UPDATE passwords SET used_at = $now WHERE profile_id = $profile AND id = $id', {
      profile: this.#ctx.profileId, id, now: this.#ctx.now(),
    });
  }

  delete(id: number): void {
    this.get(id);
    this.#ctx.db.run('DELETE FROM passwords WHERE profile_id = $profile AND id = $id', { profile: this.#ctx.profileId, id });
  }

  clear(): void {
    this.#ctx.db.run('DELETE FROM passwords WHERE profile_id = $profile', { profile: this.#ctx.profileId });
  }

  /** Gộp nhiều lần ghi khi nhập file: hỏng giữa chừng thì không mục nào được thêm. */
  together<T>(work: () => T): T {
    return this.#ctx.db.transaction(work);
  }

  /** Website mà người dùng không muốn được hỏi lưu nữa. */
  neverList(): string[] {
    return this.#ctx.db
      .all<{ origin: string }>('SELECT origin FROM password_never WHERE profile_id = $profile ORDER BY origin', { profile: this.#ctx.profileId })
      .map((row) => row.origin);
  }

  setNever(site: string, never: boolean): void {
    const key = { profile: this.#ctx.profileId, origin: check.origin(site) };
    this.#ctx.db.run(
      never
        ? 'INSERT INTO password_never (profile_id, origin) VALUES ($profile, $origin) ON CONFLICT DO NOTHING'
        : 'DELETE FROM password_never WHERE profile_id = $profile AND origin = $origin',
      key,
    );
  }
}

const taken = (): DataError => new DataError('CONFLICT', 'Tài khoản này của trang đã được lưu rồi.');

function sealedText(value: string): string {
  // Cắt bớt sẽ làm hỏng mật khẩu, nên quá dài thì từ chối.
  if (typeof value !== 'string' || !value || value.length > MAX_SEALED) throw new DataError('VALIDATION', 'Mật khẩu không hợp lệ.');
  return value;
}
