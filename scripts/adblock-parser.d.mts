export interface Lists {
  block: object[]; allow: object[]; popup: object[]; popupAllow: object[];
  generic: Set<string>; specific: Map<string, Set<string>>; unhide: Map<string, Set<string>>;
  noGeneric: Set<string>; noHiding: Set<string>; skipped: number;
}
export function emptyLists(): Lists;
export function parseLine(lists: Lists, line: string): void;
export function merge(conditions: object[]): object[];
