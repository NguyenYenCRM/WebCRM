import { createHash } from 'node:crypto';

/** Danh sách chặn nhỏ, cùng định dạng với scripts/build-blocklist.mjs. */
export function makeBlocklist(names: { danger: string[]; adult: string[]; gambling: string[] }, version = '2099-01-01T00:00'): Buffer {
  const section = (list: string[]): Buffer => Buffer.concat(list.map((n) => createHash('sha256').update(n).digest().subarray(0, 6)).sort(Buffer.compare));
  const about = Buffer.from(JSON.stringify({
    version, counts: { danger: names.danger.length, adult: names.adult.length, gambling: names.gambling.length },
    words: { adult: ['porn'], gambling: ['nhacai'] }, except: ['pornic']
  }));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(about.length);
  return Buffer.concat([Buffer.from('WCB1'), size, about, section(names.danger), section(names.adult), section(names.gambling)]);
}
