import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { session, type Session } from 'electron';
import type { ModelFiles } from '../../translate/engine';
import { MODELS_HOME, parseRegistry, REGISTRY_URL, type Registry } from './registry';

const STALL_MS = 60_000;
const MAX_FILE = 200_000_000;
const unpack = promisify(gunzip);

/** Lỗi có câu giải thích cho người dùng. */
export class ModelError extends Error {}

export type Progress = (received: number, total: number) => void;

/** Tải và giữ các bộ ngôn ngữ; mỗi cặp ngôn ngữ một thư mục, chỉ dùng khi có đủ file. */
export class ModelStore {
  private readonly web: Session = session.fromPartition('webcrm-translate');
  private registry: Registry | null = null;

  constructor(private folder: string) {}

  /** Các file của một cặp đã tải xong, hoặc null. */
  find(pair: string): ModelFiles | null {
    const at = join(this.folder, pair);
    try {
      const names = JSON.parse(readFileSync(join(at, 'xong.json'), 'utf8')) as { vocabs: number };
      const files = { pair, model: join(at, 'model.bin'), shortlist: join(at, 'shortlist.bin'), vocabs: Array.from({ length: names.vocabs }, (_, i) => join(at, `vocab${i}.spm`)) };
      return [files.model, files.shortlist, ...files.vocabs].every((f) => existsSync(f)) ? files : null;
    } catch {
      return null;
    }
  }

  /** Dung lượng đang dùng, tính bằng byte. */
  size(): number {
    try {
      return readdirSync(this.folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).reduce((sum, f) => sum + statSync(join(f.parentPath, f.name)).size, 0);
    } catch {
      return 0;
    }
  }

  async clear(): Promise<void> {
    this.registry = null;
    await rm(this.folder, { recursive: true, force: true });
  }

  /** Tải các cặp còn thiếu. Hủy giữa chừng thì không để lại phần dở. */
  async fetch(pairs: string[], signal: AbortSignal, onProgress: Progress): Promise<void> {
    const missing = pairs.filter((pair) => !this.find(pair));
    if (!missing.length) return;
    const registry = await this.list(signal);
    const files = missing.flatMap((pair) => {
      const entry = registry[pair];
      if (!entry) throw new ModelError('Chưa có bộ dịch cho ngôn ngữ này.');
      return [
        { pair, path: entry.model, name: 'model.bin', sha256: entry.sha256 },
        { pair, path: entry.shortlist, name: 'shortlist.bin', sha256: null },
        ...entry.vocabs.map((path, i) => ({ pair, path, name: `vocab${i}.spm`, sha256: null }))
      ];
    });
    const stop = new AbortController();
    const any = AbortSignal.any([signal, stop.signal]);
    try {
      // Mở hết trước để biết tổng dung lượng.
      const opened = await Promise.all(files.map(async (file) => ({ ...file, response: await this.open(MODELS_HOME + file.path, any) })));
      const total = opened.reduce((sum, { response }) => sum + Number(response.headers.get('content-length') ?? 0), 0);
      let received = 0;
      onProgress(0, total);
      await Promise.all(opened.map(async ({ pair, name, sha256, response }) => {
        const packed = await readAll(response, stop, (bytes) => onProgress((received += bytes), total));
        const data = packed[0] === 0x1f && packed[1] === 0x8b ? await unpack(packed, { maxOutputLength: MAX_FILE }) : packed;
        if (sha256 && createHash('sha256').update(data).digest('hex') !== sha256) throw new ModelError('Bộ ngôn ngữ tải về bị hỏng nên đã bị bỏ. Hãy thử lại.');
        any.throwIfAborted();
        mkdirSync(join(this.folder, pair), { recursive: true });
        await writeFile(join(this.folder, pair, `${name}.tai`), data);
        await rename(join(this.folder, pair, `${name}.tai`), join(this.folder, pair, name));
      }));
      any.throwIfAborted();
      for (const pair of missing) writeFileSync(join(this.folder, pair, 'xong.json'), JSON.stringify({ vocabs: registry[pair]!.vocabs.length }));
    } catch (error) {
      stop.abort();
      for (const pair of missing) if (!this.find(pair)) await rm(join(this.folder, pair), { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  private async list(signal: AbortSignal): Promise<Registry> {
    if (this.registry) return this.registry;
    const response = await this.open(REGISTRY_URL, AbortSignal.any([signal, AbortSignal.timeout(30_000)]));
    const registry = parseRegistry(await response.json());
    if (!Object.keys(registry).length) throw new ModelError('Không đọc được danh sách bộ ngôn ngữ. Hãy thử lại sau.');
    return (this.registry = registry);
  }

  private async open(url: string, signal: AbortSignal): Promise<Response> {
    const response = await this.web.fetch(url, { credentials: 'omit', signal });
    if (!response.ok || !response.body) throw new ModelError(`Không tải được bộ ngôn ngữ (lỗi ${response.status}).`);
    return response;
  }
}

async function readAll(response: Response, stop: AbortController, onBytes: (bytes: number) => void): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  const reader = response.body!.getReader();
  let stall = setTimeout(() => stop.abort(), STALL_MS);
  try {
    for (let size = 0; ;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks);
      clearTimeout(stall);
      stall = setTimeout(() => stop.abort(), STALL_MS);
      if ((size += value.byteLength) > MAX_FILE) throw new ModelError('Bộ ngôn ngữ lớn bất thường nên đã bị bỏ.');
      chunks.push(value);
      onBytes(value.byteLength);
    }
  } finally {
    clearTimeout(stall);
  }
}
