import { BACKUP_CHANNELS as C } from '../../../shared/backup';
import { backUp, exportHistory, restoreBackup } from '../backup-actions';
import type { Handle } from './library';

export function registerBackupIpc(handle: Handle): void {
  handle(C.save, (c) => backUp(c.window, c.profiles));
  handle(C.restore, (c) => restoreBackup(c.window, c.profiles));
  handle(C.exportHistory, (c) => exportHistory(c.window, c.profiles.normal(c.profile).store));
}
