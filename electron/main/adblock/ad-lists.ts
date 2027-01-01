import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { downloadList } from '../list-download';
import { extensionFiles, hideCss, hideSpecific, TEMPLATE } from './extension-files';
import { parseFilters, type AdFilters } from './filters';
import { AdMatcher } from './matcher';

const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 6 * 3_600_000;

export interface AdListsOptions {
  /** Bộ lọc kèm trong ứng dụng. */
  bundled: string;
  /** Bộ lọc mới tải về. */
  downloaded: string;
  /** Nơi đặt file của tiện ích kèm sẵn. */
  directory: string;
  repository: string;
}

/** Bộ lọc quảng cáo dùng chung cho mọi hồ sơ. Bộ lọc mới tải về có hiệu lực từ lần mở WebCRM kế tiếp. */
export class AdLists {
  readonly filters: AdFilters | null;
  private saved: string;
  private requests: AdMatcher | null = null;
  private popups: AdMatcher | null = null;

  constructor(private options: AdListsOptions) {
    const lists = [options.bundled, options.downloaded].map((path) => this.read(path)).filter((l): l is AdFilters => l !== null);
    this.filters = lists.sort((a, b) => b.version.localeCompare(a.version))[0] ?? null;
    this.saved = this.filters?.version ?? '';
  }

  private read(path: string): AdFilters | null {
    try {
      return existsSync(path) ? parseFilters(readFileSync(path)) : null;
    } catch (error) {
      console.error('[webcrm] Không đọc được bộ lọc quảng cáo:', error);
      return null;
    }
  }

  private folderPath: string | null = null;
  /** Thư mục của tiện ích kèm sẵn, được tạo khi bộ lọc hoặc WebCRM đổi. Chromium chỉ nạp được tiện ích từ thư mục thật trên đĩa. */
  folder(): string {
    if (this.folderPath) return this.folderPath;
    if (!this.filters) throw new Error('Không có bộ lọc quảng cáo.');
    const name = `${this.filters.version.replace(/\D/g, '')}-${TEMPLATE}`;
    const { directory } = this.options;
    mkdirSync(directory, { recursive: true });
    for (const old of readdirSync(directory)) {
      if (old === name) continue;
      try {
        rmSync(join(directory, old), { recursive: true, force: true });
      } catch (error) {
        console.error('[webcrm] Chưa xóa được bộ lọc quảng cáo cũ:', error);
      }
    }
    const target = join(directory, name);
    if (!existsSync(join(target, 'manifest.json'))) {
      mkdirSync(target, { recursive: true });
      for (const [file, text] of Object.entries(extensionFiles(this.filters))) writeFileSync(join(target, file), text);
    }
    return (this.folderPath = target);
  }

  get matcher(): AdMatcher | null {
    if (this.filters) this.requests ??= new AdMatcher(this.filters.block, this.filters.allow);
    return this.requests;
  }

  blocksPopup(url: string, opener: string): boolean {
    if (!this.filters) return false;
    this.popups ??= new AdMatcher(this.filters.popup, this.filters.popupAllow);
    return this.popups.blocks({ url, type: null, initiator: opener });
  }

  get hideCss(): string {
    return this.filters ? hideCss(this.filters) : '';
  }
  get hideScript(): string {
    return this.filters ? hideSpecific(this.filters) : '';
  }

  start(): void {
    if (!this.options.repository) return;
    setTimeout(() => void this.update(), FIRST_CHECK_MS).unref();
    setInterval(() => void this.update(), CHECK_EVERY_MS).unref();
  }

  /** Lỗi mạng hay file hỏng thì vẫn dùng bộ lọc đang có. */
  async update(): Promise<boolean> {
    const { repository, downloaded } = this.options;
    try {
      const version = (await downloadList(repository, 'adblock-version.txt')).toString('utf8').trim();
      if (version <= this.saved) return false;
      const file = await downloadList(repository, 'adblock.json.gz');
      const fresh = parseFilters(file).version;
      if (fresh <= this.saved) return false;
      writeFileSync(`${downloaded}.tam`, file);
      renameSync(`${downloaded}.tam`, downloaded);
      this.saved = fresh;
      return true;
    } catch {
      return false;
    }
  }
}
