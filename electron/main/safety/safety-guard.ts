import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { session } from 'electron';
import { belongsTo, parseSites, SAFETY_CATEGORIES, siteOf, type SafetyCategory } from '../../../shared/safety';
import type { ProfileContext } from '../data-port';
import { Blocklist } from './blocklist';

const FIRST_CHECK_MS = 20_000;
const CHECK_EVERY_MS = 6 * 3_600_000;
const TIMEOUT_MS = 60_000;
const MAX_BYTES = 20_000_000;

export interface SafetyGuardOptions {
  /** Danh sách kèm trong ứng dụng. */
  bundled: string;
  /** Danh sách mới tải về. */
  downloaded: string;
  /** Kho GitHub có nhánh `danh-sach-chan`; rỗng thì không tự cập nhật. */
  repository: string;
}

/**
 * Trả lời một câu hỏi: trang này có bị chặn không. Việc tra nằm hoàn toàn trên máy, không địa chỉ nào được gửi đi.
 * Các tab tự hỏi trước khi mở trang; không gắn vào session.webRequest vì nó làm tắt tiện ích chặn quảng cáo.
 */
export class SafetyGuard {
  private list: Blocklist | null;
  /** Trang nguy hiểm mà người dùng vẫn chọn mở, chỉ nhớ tới khi tắt ứng dụng. */
  private accepted = new WeakMap<ProfileContext, Set<string>>();

  constructor(private options: SafetyGuardOptions) {
    const lists = [options.bundled, options.downloaded].map((path) => this.read(path)).filter((l): l is Blocklist => l !== null);
    this.list = lists.sort((a, b) => b.about.version.localeCompare(a.about.version))[0] ?? null;
  }

  private read(path: string): Blocklist | null {
    try {
      return existsSync(path) ? Blocklist.parse(readFileSync(path)) : null;
    } catch (error) {
      console.error('[webcrm] Không đọc được danh sách chặn:', error);
      return null;
    }
  }

  get version(): string | null {
    return this.list?.about.version ?? null;
  }

  check(url: string, profile: ProfileContext): SafetyCategory | null {
    const site = siteOf(url);
    if (!site || !this.list) return null;
    const { list } = this;
    const category = SAFETY_CATEGORIES.find((c) => profile.prefs.get(`safety.${c}`) && list.has(site, c));
    if (!category) return null;
    if (category === 'danger' && this.accepted.get(profile)?.has(site)) return null;
    return parseSites(profile.prefs.get('safety.allowed')).some((s) => belongsTo(site, s)) ? null : category;
  }

  accept(url: string, profile: ProfileContext): void {
    const sites = this.accepted.get(profile) ?? new Set();
    this.accepted.set(profile, sites.add(siteOf(url)));
  }

  start(): void {
    if (!this.options.repository) return;
    setTimeout(() => void this.update(), FIRST_CHECK_MS).unref();
    setInterval(() => void this.update(), CHECK_EVERY_MS).unref();
  }

  /** Lấy danh sách mới nếu có. Lỗi mạng hay file hỏng thì vẫn dùng danh sách đang có. */
  async update(): Promise<boolean> {
    try {
      const base = `https://raw.githubusercontent.com/${this.options.repository}/danh-sach-chan`;
      const version = (await this.download(`${base}/blocklist-version.txt`)).toString('utf8').trim();
      if (this.version && version <= this.version) return false;
      const file = await this.download(`${base}/blocklist.bin`);
      const list = Blocklist.parse(file);
      if (this.version && list.about.version <= this.version) return false;
      this.list = list;
      writeFileSync(`${this.options.downloaded}.tam`, file);
      renameSync(`${this.options.downloaded}.tam`, this.options.downloaded);
      return true;
    } catch {
      return false;
    }
  }

  private async download(url: string): Promise<Buffer> {
    const response = await session.fromPartition('webcrm-safety').fetch(url, { credentials: 'omit', cache: 'no-cache', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(String(response.status));
    const file = Buffer.from(await response.arrayBuffer());
    if (file.length > MAX_BYTES) throw new Error('Danh sách quá lớn');
    return file;
  }
}
