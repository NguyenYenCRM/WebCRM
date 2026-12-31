import type { NavigationEntry, WebContents } from 'electron';

/** Electron 32 (bản cho máy Mac cũ) chưa có getAllEntries và restore. */
type History = WebContents['navigationHistory'];
type Partially<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
type AnyHistory = Partially<History, 'getAllEntries' | 'restore'>;

export function allEntries(history: History): NavigationEntry[] {
  const any = history as AnyHistory;
  if (any.getAllEntries) return any.getAllEntries.call(history);
  return Array.from({ length: history.length() }, (_, i) => history.getEntryAtIndex(i));
}

/** Trên Electron 32 chỉ mở lại được trang hiện tại, không có các trang trước và sau. */
export function restoreEntries(contents: WebContents, entries: NavigationEntry[], index: number): Promise<void> {
  const any = contents.navigationHistory as AnyHistory;
  if (any.restore) return any.restore.call(contents.navigationHistory, { entries, index });
  return contents.loadURL(entries[index]!.url);
}
