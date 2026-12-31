import { UPDATE_CHANNELS as C } from '../../../shared/update-api';
import type { Updater } from '../updater';
import type { Handle } from './library';

export function registerUpdateIpc(handle: Handle, updater: Updater): void {
  handle(C.check, () => updater.check());
  handle(C.download, () => updater.download());
  handle(C.open, () => updater.open());
}
