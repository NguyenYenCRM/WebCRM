import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, dialog, type BaseWindow } from 'electron';
import type { ProfileContext } from './data-port';
import { historyCsv } from './history-csv';
import { confirm } from './library-actions';
import type { ProfileManager } from './profile-manager';

const BACKUP_FILTER = [{ name: 'Bản sao lưu WebCRM', extensions: ['webcrm'] }];

async function choosePlace(window: BaseWindow, name: string, filters: Electron.FileFilter[]): Promise<string | null> {
  const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: join(app.getPath('documents'), name), filters });
  return canceled || !filePath ? null : filePath;
}
const today = (): string => new Date().toLocaleDateString('sv-SE');

export async function backUp(window: BaseWindow, profiles: ProfileManager): Promise<string | null> {
  const file = await choosePlace(window, `webcrm-${today()}.webcrm`, BACKUP_FILTER);
  if (!file) return null;
  profiles.backup(file);
  return `Đã sao lưu vào ${file}`;
}

export async function restoreBackup(window: BaseWindow, profiles: ProfileManager): Promise<string | null> {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: BACKUP_FILTER });
  const file = filePaths[0];
  if (canceled || !file) return null;
  const detail = 'Dấu trang, lịch sử, cài đặt và thông tin điền sẵn của mọi hồ sơ được thay bằng dữ liệu trong bản sao lưu. WebCRM sẽ đóng và mở lại. Dữ liệu hiện tại được giữ trong một file riêng trên máy này.';
  if (!(await confirm(window, 'Khôi phục từ bản sao lưu này?', detail, 'Khôi phục'))) return null;
  profiles.restoreOnNextStart(file);
  app.relaunch();
  app.quit();
  return 'Đang mở lại WebCRM…';
}

export async function exportHistory(window: BaseWindow, store: ProfileContext['store']): Promise<string | null> {
  const file = await choosePlace(window, `lich-su-webcrm-${today()}.csv`, [{ name: 'Bảng CSV', extensions: ['csv'] }]);
  if (!file) return null;
  await writeFile(file, historyCsv((query) => store.history.list(query)), 'utf8');
  return `Đã xuất lịch sử ra ${file}`;
}
