import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { DataError, toDataError } from './errors';
import { migrations, type Migration } from './migrations';

/** "WCRM": nhận ra file của WebCRM khi khôi phục bản sao lưu. */
export const APPLICATION_ID = 0x5743524d;

export type Params = Record<string, SQLInputValue>;

export interface OpenResult {
  db: Database;
  /** Có giá trị khi file cũ bị hỏng: file đó được giữ lại ở đường dẫn này và một file mới được tạo. */
  corruptFileKeptAt: string | null;
}

export class Database {
  readonly path: string;
  readonly #raw: DatabaseSync;
  readonly #statements = new Map<string, StatementSync>();
  #depth = 0;

  private constructor(path: string, raw: DatabaseSync) {
    this.path = path;
    this.#raw = raw;
  }

  /** Mở file và chạy migration. Ném lỗi nếu file hỏng; không đụng tới file đó. */
  static open(path: string, list: readonly Migration[] = migrations): Database {
    const inMemory = path === ':memory:';
    let raw: DatabaseSync | undefined;
    try {
      if (!inMemory) mkdirSync(dirname(path), { recursive: true });
      raw = new DatabaseSync(path, { timeout: 5000, enableForeignKeyConstraints: true });
      raw.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA secure_delete = ON;
        PRAGMA temp_store = MEMORY;
      `);
      const db = new Database(path, raw);
      db.#migrate(list);
      return db;
    } catch (error) {
      if (raw?.isOpen) raw.close();
      throw toDataError(error);
    }
  }

  /** Như open(), nhưng nếu file hỏng thì giữ file đó sang một bên và tạo file mới để ứng dụng vẫn chạy. */
  static openOrRecover(path: string): OpenResult {
    try {
      const db = Database.open(path);
      try {
        db.assertHealthy();
      } catch (error) {
        db.close();
        throw error;
      }
      return { db, corruptFileKeptAt: null };
    } catch (error) {
      if (!(error instanceof DataError) || error.code !== 'CORRUPT') throw error;
      const keptAt = `${path}.corrupt-${Date.now()}`;
      moveDatabase(path, keptAt);
      return { db: Database.open(path), corruptFileKeptAt: keptAt };
    }
  }

  get<T>(sql: string, params: Params = {}): T | undefined {
    return this.#guard(() => this.#statement(sql).get(params) as T | undefined);
  }

  all<T>(sql: string, params: Params = {}): T[] {
    return this.#guard(() => this.#statement(sql).all(params) as T[]);
  }

  run(sql: string, params: Params = {}): { changes: number; id: number } {
    return this.#guard(() => {
      const result = this.#statement(sql).run(params);
      return { changes: Number(result.changes), id: Number(result.lastInsertRowid) };
    });
  }

  /** Chạy trọn vẹn hoặc không gì cả. Gọi lồng nhau được, nhờ savepoint. */
  transaction<T>(work: () => T): T {
    const outer = this.#depth === 0;
    const name = `sp_${this.#depth}`;
    this.#exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
    this.#depth += 1;
    try {
      const result = work();
      this.#exec(outer ? 'COMMIT' : `RELEASE ${name}`);
      return result;
    } catch (error) {
      // SQLite có thể đã tự rollback (ví dụ khi đầy đĩa).
      if (this.#raw.isOpen && this.#raw.isTransaction) {
        this.#exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`);
      }
      throw toDataError(error);
    } finally {
      this.#depth -= 1;
    }
  }

  get version(): number {
    return this.get<{ user_version: number }>('PRAGMA user_version')!.user_version;
  }

  assertHealthy(): void {
    const row = this.get<{ quick_check: string }>('PRAGMA quick_check(1)');
    if (row?.quick_check !== 'ok') {
      throw new DataError('CORRUPT', `File cơ sở dữ liệu bị hỏng: ${row?.quick_check}`);
    }
  }

  /** Ghi một bản sao đầy đủ, nhất quán, kể cả khi ứng dụng đang chạy. */
  copyTo(target: string): void {
    const temporary = `${target}.tmp`;
    this.#guard(() => {
      mkdirSync(dirname(target), { recursive: true });
      rmSync(temporary, { force: true });
      this.#raw.prepare('VACUUM INTO ?').run(temporary);
      renameSync(temporary, target);
    });
  }

  /** Sau khi xóa dữ liệu riêng tư: dồn WAL vào file chính để nội dung đã xóa không còn nằm trong WAL. */
  flushDeleted(): void {
    if (this.#depth === 0) this.#exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  get isOpen(): boolean {
    return this.#raw.isOpen;
  }

  close(): void {
    this.#statements.clear();
    if (this.#raw.isOpen) this.#raw.close();
  }

  #statement(sql: string): StatementSync {
    let statement = this.#statements.get(sql);
    if (!statement) {
      statement = this.#raw.prepare(sql);
      this.#statements.set(sql, statement);
    }
    return statement;
  }

  #exec(sql: string): void {
    this.#guard(() => this.#raw.exec(sql));
  }

  #guard<T>(work: () => T): T {
    try {
      return work();
    } catch (error) {
      throw toDataError(error);
    }
  }

  #migrate(list: readonly Migration[]): void {
    const current = this.version;
    const latest = list.at(-1)?.version ?? 0;
    if (current > latest) {
      throw new DataError(
        'NEWER_VERSION',
        `Dữ liệu được tạo bởi phiên bản WebCRM mới hơn (${current} > ${latest}). Hãy cập nhật ứng dụng.`,
      );
    }
    const pending = list.filter((migration) => migration.version > current);
    if (pending.length === 0) return;

    // Có dữ liệu cũ thì sao lưu trước khi đổi cấu trúc.
    if (current > 0 && this.path !== ':memory:') this.copyTo(`${this.path}.before-v${latest}.bak`);

    for (const migration of pending) {
      this.transaction(() => {
        this.#exec(migration.sql);
        this.#exec(`PRAGMA user_version = ${migration.version}`);
        this.#exec(`PRAGMA application_id = ${APPLICATION_ID}`);
      });
    }
  }
}

/** Đổi tên file dữ liệu cùng hai file phụ -wal và -shm của SQLite. */
export function moveDatabase(from: string, to: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    if (existsSync(from + suffix)) renameSync(from + suffix, to + suffix);
  }
}
