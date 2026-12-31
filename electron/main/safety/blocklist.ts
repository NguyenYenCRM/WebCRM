import { createHash } from 'node:crypto';
import { SAFETY_CATEGORIES, type SafetyCategory } from '../../../shared/safety';

const HASH = 6;
const HEADER = 8;

interface About {
  version: string;
  counts: Record<SafetyCategory, number>;
  words: Partial<Record<SafetyCategory, string[]>>;
  except: string[];
}

/** Đọc file do scripts/build-blocklist.mjs tạo ra; cách xếp dữ liệu ghi ở đầu file đó. */
export class Blocklist {
  private constructor(readonly about: About, private sections: Record<SafetyCategory, Buffer>) {}

  /** Báo lỗi khi file hỏng hoặc thiếu, để nơi gọi giữ danh sách đang dùng. */
  static parse(file: Buffer): Blocklist {
    if (file.length < HEADER || file.toString('latin1', 0, 4) !== 'WCB1') throw new Error('Không phải danh sách chặn');
    let at = HEADER + file.readUInt32BE(4);
    const about = JSON.parse(file.toString('utf8', HEADER, at)) as About;
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(about.version) || !Array.isArray(about.except)) throw new Error('Danh sách chặn bị hỏng');
    const sections = {} as Record<SafetyCategory, Buffer>;
    for (const category of SAFETY_CATEGORIES) {
      const count = about.counts[category];
      if (!Number.isInteger(count) || count < 1) throw new Error('Danh sách chặn bị hỏng');
      sections[category] = file.subarray(at, at += count * HASH);
    }
    if (at !== file.length) throw new Error('Danh sách chặn bị thiếu');
    return new Blocklist(about, sections);
  }

  /** `site` là tên miền viết thường. Trang con của một tên bị chặn cũng bị chặn. */
  has(site: string, category: SafetyCategory): boolean {
    for (let name = site; name; name = name.includes('.') ? name.slice(name.indexOf('.') + 1) : '') {
      if (this.find(this.sections[category], createHash('sha256').update(name).digest().subarray(0, HASH))) return true;
    }
    return !this.about.except.some((w) => site.includes(w)) && (this.about.words[category] ?? []).some((w) => site.includes(w));
  }

  private find(section: Buffer, hash: Buffer): boolean {
    let low = 0;
    let high = section.length / HASH - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const order = section.compare(hash, 0, HASH, middle * HASH, (middle + 1) * HASH);
      if (order === 0) return true;
      if (order < 0) low = middle + 1;
      else high = middle - 1;
    }
    return false;
  }
}
