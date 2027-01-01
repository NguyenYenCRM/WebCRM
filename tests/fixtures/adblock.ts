import { gzipSync } from 'node:zlib';
import { emptyLists, merge, parseLine } from '../../scripts/adblock-parser.mjs';

/** Bộ lọc nhỏ từ vài dòng cú pháp Adblock Plus, cùng định dạng với scripts/build-adblock.mjs. */
export function makeFilters(lines: string[], version = '2099-01-01T00:00'): Buffer {
  const lists = emptyLists();
  for (const line of lines) parseLine(lists, line);
  const group = (map: Map<string, Set<string>>): Record<string, string[]> => Object.fromEntries([...map].map(([k, v]) => [k, [...v]]));
  return gzipSync(JSON.stringify({
    format: 1, version, block: merge(lists.block), allow: merge(lists.allow), popup: merge(lists.popup), popupAllow: merge(lists.popupAllow),
    generic: [...lists.generic], specific: group(lists.specific), unhide: group(lists.unhide), noGeneric: [...lists.noGeneric], noHiding: [...lists.noHiding]
  }));
}
