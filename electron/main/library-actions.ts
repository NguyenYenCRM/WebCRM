import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, dialog, type BaseWindow, type Session } from 'electron';
import type { HistoryRange } from '../../shared/library';
import type { DataKind } from '../../shared/privacy';
import type { ImportResult } from '../database/bookmark-html';
import type { BrowserWindowController } from './browser-window';
import type { ProfileContext } from './data-port';
import { findBrowsers, importFromBrowser } from './tools/import-browsers';

const MAX_IMPORT_BYTES = 50_000_000;
const HTML_FILTER = [{ name: 'Dấu trang HTML', extensions: ['html', 'htm'] }];
const HOUR = 3_600_000;
const RANGES: Record<Exclude<HistoryRange, 'all'>, { ms: number; label: string }> = {
  hour: { ms: HOUR, label: 'trong một giờ qua' },
  day: { ms: 24 * HOUR, label: 'trong 24 giờ qua' },
  week: { ms: 7 * 24 * HOUR, label: 'trong 7 ngày qua' },
  month: { ms: 28 * 24 * HOUR, label: 'trong 4 tuần qua' }
};
/** File chạy được: hỏi lại trước khi mở, vì mở là chạy chương trình. */
const EXECUTABLE = /\.(exe|msi|msix|bat|cmd|com|scr|ps1|vbs|js|jse|wsf|hta|jar|lnk|reg|dmg|pkg|app|command|sh|run|deb|rpm|appimage)$/i;

export async function confirm(window: BaseWindow, message: string, detail: string, action: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning', message, detail, buttons: [action, 'Hủy'], defaultId: 1, cancelId: 1
  });
  return response === 0;
}

/** Hồ sơ có dấu trang chưa thuộc tài khoản nào: hỏi chúng là của ai trước khi gửi vào tài khoản vừa đăng nhập. */
export async function askOwner(window: BaseWindow, email: string, count: number): Promise<'mine' | 'other' | null> {
  const { response } = await dialog.showMessageBox(window, {
    type: 'question', message: `${count} dấu trang đang có trên máy này là của ${email}?`,
    detail: 'Nếu là của bạn, chúng được gộp vào tài khoản. Nếu là của người khác, WebCRM mở một hồ sơ riêng cho bạn: dấu trang, lịch sử và đăng nhập website của hai người tách hẳn nhau.',
    buttons: ['Của tôi, gộp vào tài khoản', 'Của người khác, mở hồ sơ riêng', 'Hủy'], defaultId: 2, cancelId: 2, noLink: true
  });
  return response === 0 ? 'mine' : response === 1 ? 'other' : null;
}

/** Tài khoản mới còn trống và không trình duyệt nào trên máy đăng nhập đúng email này: hỏi, không tự lấy, vì có thể là của người khác. */
export async function offerBookmarks(controller: BrowserWindowController | undefined, email: string): Promise<void> {
  const sources = findBrowsers().slice(0, 4);
  if (!controller || !sources.length) return;
  const { response } = await dialog.showMessageBox(controller.window, {
    type: 'question', message: 'Lấy dấu trang từ trình duyệt đang có trên máy?',
    detail: `Các trang được chép vào tài khoản ${email}, máy khác đăng nhập cũng thấy. Chỉ chọn trình duyệt của chính bạn.`,
    buttons: [...sources.map(({ label, emails }) => (emails[0] ? `${label}, ${emails[0]}` : label)), 'Không lấy'],
    defaultId: sources.length, cancelId: sources.length, noLink: true
  });
  const source = sources[response];
  if (!source) return;
  try {
    controller.notify(importSummary(importFromBrowser(controller.profile.store, source.id)));
    controller.libraryChanged('bookmarks');
  } catch (error) {
    controller.notify(error instanceof Error ? error.message : 'Không lấy được dấu trang.');
  }
}

export async function importBookmarks(window: BaseWindow, { store }: ProfileContext): Promise<string | null> {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: HTML_FILTER });
  const file = filePaths[0];
  if (canceled || !file) return null;
  if ((await stat(file)).size > MAX_IMPORT_BYTES) throw new Error('File dấu trang quá lớn.');
  return importSummary(store.importBookmarks(await readFile(file, 'utf8')));
}

export function importSummary({ bookmarks, folders, duplicates, unsupported }: ImportResult): string {
  if (!bookmarks && !folders && duplicates && !unsupported) return `Không có gì mới: ${duplicates} mục đã có sẵn trong WebCRM.`;
  const parts = [`Đã nhập ${bookmarks} dấu trang và ${folders} thư mục.`];
  if (duplicates) parts.push(`${duplicates} mục đã có sẵn.`);
  if (unsupported) parts.push(`${unsupported} mục có địa chỉ không dùng được.`);
  return parts.join(' ');
}

export async function exportBookmarks(window: BaseWindow, { store }: ProfileContext): Promise<string | null> {
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    defaultPath: join(app.getPath('documents'), 'dau-trang-webcrm.html'), filters: HTML_FILTER
  });
  if (canceled || !filePath) return null;
  await writeFile(filePath, store.exportBookmarks(), 'utf8');
  return `Đã xuất dấu trang ra ${filePath}`;
}

export async function clearHistory(window: BaseWindow, { store }: ProfileContext, range: HistoryRange): Promise<boolean> {
  const label = range === 'all' ? 'từ trước đến nay' : RANGES[range].label;
  if (!(await confirm(window, `Xóa lịch sử ${label}?`, 'Không khôi phục lại được các mục đã xóa.', 'Xóa'))) return false;
  eraseHistory(store, range);
  return true;
}

function eraseHistory(store: ProfileContext['store'], range: HistoryRange): void {
  if (range === 'all') {
    store.history.clear();
    // Tab vừa đóng và phiên cũ cũng cho biết đã xem gì; phiên đang mở sẽ được lưu lại ngay sau đó.
    store.sessions.clear();
  } else store.history.deleteRange(Date.now() - RANGES[range].ms, Date.now() + 1);
}

/** Xóa các loại dữ liệu đã chọn của một hồ sơ. Khoảng thời gian chỉ áp dụng cho lịch sử. */
export async function clearBrowsingData(
  { store, downloads, isPrivate }: ProfileContext, session: Session, kinds: DataKind[], range: HistoryRange
): Promise<void> {
  if (kinds.includes('history') && !isPrivate) eraseHistory(store, range);
  if (kinds.includes('passwords') && !isPrivate) store.passwords.clear();
  if (kinds.includes('downloads')) downloads.clearFinished();
  if (kinds.includes('permissions')) store.permissions.reset();
  if (kinds.includes('cookies')) {
    await session.clearStorageData();
    await session.clearAuthCache();
    // Dọn cả những sổ ghi nội bộ của Chromium mà clearStorageData bỏ qua.
    await session.clearData(kinds.includes('cache') ? {} : { dataTypes: ['backgroundFetch', 'cookies', 'fileSystems', 'indexedDB', 'localStorage', 'serviceWorkers'] });
  }
  if (kinds.includes('cache')) {
    await session.clearCache();
    await session.clearCodeCaches({});
    await session.clearHostResolverCache();
  }
}

export async function clearSite(session: Session, origin: string): Promise<void> {
  await session.clearData({ origins: [origin] });
}

export async function deleteHistorySite(window: BaseWindow, { store }: ProfileContext, host: string): Promise<boolean> {
  const site = host.replace(/^www\./, '');
  if (!(await confirm(window, `Xóa toàn bộ lịch sử của ${site}?`, 'Gồm cả các tên miền con. Không khôi phục lại được.', 'Xóa'))) return false;
  store.history.deleteSite(host);
  return true;
}

export async function openDownload(window: BaseWindow, { store, downloads }: ProfileContext, id: number): Promise<void> {
  const { fileName } = store.downloads.get(id);
  if (
    EXECUTABLE.test(fileName) &&
    !(await confirm(window, `Mở "${fileName}"?`, 'File này có thể chạy chương trình trên máy. Chỉ mở nếu bạn tin nơi đã tải nó.', 'Mở'))
  ) return;
  await downloads.openFile(id);
}

export async function chooseDownloadDirectory(window: BaseWindow, { store }: ProfileContext): Promise<void> {
  const current = store.settings.get('downloads.directory') ?? app.getPath('downloads');
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    defaultPath: current, properties: ['openDirectory', 'createDirectory']
  });
  if (!canceled && filePaths[0]) store.settings.set('downloads.directory', filePaths[0]);
}
