/**
 * Bản cho máy Mac cũ chạy Electron 32, chưa có node:sqlite. File này thay thế module đó
 * bằng better-sqlite3, chỉ với phần mà lớp dữ liệu của WebCRM dùng tới.
 */
import Sqlite from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

type Value = null | number | bigint | string | Uint8Array;
type Bindings = [Record<string, Value>] | Value[];

const NATIVE = 'better_sqlite3.node';

/** Trong bản đóng gói, thư viện nằm cạnh app.asar. Khi chạy thử thì lấy trong vendor/. */
function nativeBinding(): string {
  const packaged = join(process.resourcesPath ?? '', NATIVE);
  if (process.resourcesPath && existsSync(packaged)) return packaged;
  const runtime = process.versions.electron ? 'electron' : 'node';
  return join(process.cwd(), 'vendor/sqlite', `${runtime}-v${process.versions.modules}-${process.platform}-${process.arch}`, NATIVE);
}

/** Mã chính của SQLite: https://sqlite.org/rescode.html */
const PRIMARY_CODES: Record<string, number> = {
  BUSY: 5, LOCKED: 6, READONLY: 8, CORRUPT: 11, FULL: 13, CANTOPEN: 14, CONSTRAINT: 19, NOTADB: 26
};

/** Đổi lỗi sang dạng của node:sqlite để toDataError() nhận ra. */
function translate<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    const e = error as Error & { code?: string; errcode?: number };
    const name = /^SQLITE_([A-Z]+)/.exec(e.code ?? '')?.[1];
    if (name) e.errcode = PRIMARY_CODES[name] ?? 1;
    else if (e.message === 'The database connection is not open') e.code = 'ERR_INVALID_STATE';
    throw e;
  }
}

export class StatementSync {
  readonly #names: string[];

  constructor(private readonly statement: Sqlite.Statement, sql: string) {
    this.#names = [...new Set([...sql.matchAll(/[:@$]([A-Za-z_]\w*)/g)].map((m) => m[1]!))];
  }

  get(...values: Bindings): unknown {
    return translate(() => this.statement.reader ? this.statement.get(...this.#bind(values)) : void this.statement.run(...this.#bind(values)));
  }

  all(...values: Bindings): unknown[] {
    return translate(() => {
      if (this.statement.reader) return this.statement.all(...this.#bind(values));
      this.statement.run(...this.#bind(values));
      return [];
    });
  }

  run(...values: Bindings): { changes: number | bigint; lastInsertRowid: number | bigint } {
    return translate(() => {
      if (!this.statement.reader) return this.statement.run(...this.#bind(values));
      const rows = this.statement.all(...this.#bind(values));
      return { changes: rows.length, lastInsertRowid: 0 };
    });
  }

  /** node:sqlite coi tham số thiếu là NULL, còn better-sqlite3 báo lỗi. */
  #bind(values: Bindings): unknown[] {
    const first = values[0];
    if (typeof first !== 'object' || first === null || first instanceof Uint8Array) return values;
    if (this.#names.length === 0) return [];
    return [{ ...Object.fromEntries(this.#names.map((name) => [name, null])), ...first }];
  }
}

export class DatabaseSync {
  readonly #db: Sqlite.Database;

  constructor(path: string, options: { timeout?: number; enableForeignKeyConstraints?: boolean; readOnly?: boolean } = {}) {
    this.#db = translate(() => new Sqlite(path, {
      nativeBinding: nativeBinding(),
      timeout: options.timeout ?? 0,
      readonly: options.readOnly ?? false
    }));
    if (options.enableForeignKeyConstraints !== false) this.exec('PRAGMA foreign_keys = ON');
  }

  get isOpen(): boolean {
    return this.#db.open;
  }

  get isTransaction(): boolean {
    return this.#db.inTransaction;
  }

  exec(sql: string): void {
    translate(() => this.#db.exec(sql));
  }

  prepare(sql: string): StatementSync {
    return translate(() => new StatementSync(this.#db.prepare(sql), sql));
  }

  close(): void {
    translate(() => this.#db.close());
  }
}
