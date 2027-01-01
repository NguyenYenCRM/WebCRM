/**
 * Tạo resources/adblock.json.gz, bộ lọc quảng cáo mà WebCRM kèm sẵn và tự cập nhật.
 * Dùng: node scripts/build-adblock.mjs [thư mục ghi]     GitHub chạy mỗi ngày, xem .github/workflows/blocklist.yml.
 *
 * Nguồn: EasyList (The EasyList authors, https://easylist.to/, CC BY-SA 3.0; file tạo ra cũng theo giấy phép này),
 * hostsVN (MIT) và scripts/adblock-vn.txt của WebCRM. ABPVN không dùng vì giấy phép GPL-3.0.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { emptyLists, merge, parseLine } from './adblock-parser.mjs';

const out = process.argv[2] ?? new URL('../resources', import.meta.url).pathname;
const EASYLIST = 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/thirdparties/easylist/easylist.txt';
const HOSTS_VN = 'https://raw.githubusercontent.com/bigdargon/hostsVN/master/filters/adservers-all.txt';
/** Không phải quảng cáo: khung trò chuyện với người bán, chặn thì mất nút hỗ trợ của nhiều trang. */
const KEEP = /(^|\.)subiz\.com(\.vn)?$/;

async function download(url, least) {
  for (let turn = 1; ; turn++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`mã ${response.status}`);
      const lines = (await response.text()).split(/\r?\n/);
      if (lines.length < least) throw new Error(`chỉ còn ${lines.length} dòng, bình thường phải trên ${least}`);
      return lines;
    } catch (error) {
      if (turn === 3) throw new Error(`Không tải được ${url}: ${error.message}`);
    }
  }
}

const [easylist, hostsVn] = await Promise.all([download(EASYLIST, 50_000), download(HOSTS_VN, 4000)]);
const lists = emptyLists();
for (const line of easylist) parseLine(lists, line);
for (const line of hostsVn) if (!KEEP.test(line.replace(/^\|\||\^$/g, ''))) parseLine(lists, line);
for (const line of readFileSync(new URL('adblock-vn.txt', import.meta.url), 'utf8').split('\n')) parseLine(lists, line);

/** Nhiều tên miền dùng chung một nhóm phần tử, nên ghi nhóm một lần. */
const byDomain = (map) => Object.fromEntries([...map].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, set]) => [name, [...set]]));
const version = new Date().toISOString().slice(0, 16);
const data = {
  format: 1, version,
  block: merge(lists.block), allow: merge(lists.allow), popup: merge(lists.popup), popupAllow: merge(lists.popupAllow),
  generic: [...lists.generic], specific: byDomain(lists.specific), unhide: byDomain(lists.unhide),
  noGeneric: [...lists.noGeneric], noHiding: [...lists.noHiding]
};
const file = gzipSync(JSON.stringify(data), { level: 9 });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'adblock.json.gz'), file);
writeFileSync(join(out, 'adblock-version.txt'), version);
const names = data.block.reduce((n, c) => n + (c.requestDomains?.length ?? 0), 0);
console.log(`${version}: ${data.block.length} quy tắc chặn (${names} tên miền), ${data.allow.length} ngoại lệ, ${data.popup.length} quy tắc cửa sổ, ` +
  `${data.generic.length} phần tử chung, ${Object.keys(data.specific).length} trang có phần tử riêng, bỏ qua ${lists.skipped} dòng, ${(file.length / 1e6).toFixed(2)} MB`);
