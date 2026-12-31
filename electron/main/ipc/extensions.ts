import { dialog } from 'electron';
import { EXTENSION_CHANNELS as C, storeId, type Anchor, type PendingExtension } from '../../../shared/extensions';
import type { BrowserWindowController } from '../browser-window';
import type { ExtensionManager } from '../extensions/manager';
import { confirm } from '../library-actions';
import { popupExtensionMenu } from '../menu';
import type { Handle } from './library';
import { asBoolean, asInteger, asOneOf, asRecord, asString, InvalidPayload } from './validate';

/** Trong cửa sổ riêng tư, trang cài đặt vẫn quản lý tiện ích của hồ sơ thường. */
const managerOf = (c: BrowserWindowController): ExtensionManager => c.profiles.normal(c.profile).extensions!;

const asId = (value: unknown): string => {
  const id = asString(value, 32);
  if (!/^[a-p]{32}$/.test(id)) throw new InvalidPayload('Mã tiện ích không hợp lệ');
  return id;
};
const asAnchor = (value: unknown): Anchor => {
  const r = asRecord(value);
  const side = (key: string): number => asInteger(r[key], 0, 20_000);
  return { x: side('x'), y: side('y'), width: side('width'), height: side('height') };
};

async function prepare(c: BrowserWindowController, source: 'store' | 'file' | 'folder', address: string): Promise<PendingExtension | null> {
  const manager = managerOf(c);
  if (source === 'store') {
    const id = storeId(address);
    if (!id) throw new InvalidPayload('Hãy dán liên kết của một tiện ích trên Chrome Web Store.');
    return manager.prepareStore(id);
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(c.window, source === 'folder'
    ? { title: 'Chọn thư mục chứa manifest.json', properties: ['openDirectory'] }
    : { title: 'Chọn file tiện ích', properties: ['openFile'], filters: [{ name: 'Tiện ích Chrome', extensions: ['crx', 'zip'] }] });
  if (canceled || !filePaths[0]) return null;
  return source === 'folder' ? manager.prepareFolder(filePaths[0]) : manager.prepareFile(filePaths[0]);
}

export function registerExtensionsIpc(handle: Handle): void {
  handle(C.list, (c) => managerOf(c).list());
  handle(C.prepare, (c, source, address) => prepare(c, asOneOf(source, ['store', 'file', 'folder'] as const), asString(address, 2000)));
  handle(C.confirm, async (c, token) => {
    const name = await managerOf(c).confirm(asString(token, 64));
    c.notify(`Đã thêm ${name}. Trang đang mở cần tải lại để tiện ích có tác dụng.`);
  });
  handle(C.cancel, (c, token) => managerOf(c).cancel(asString(token, 64)));
  handle(C.enable, (c, id, on) => managerOf(c).setEnabled(asId(id), asBoolean(on)));
  handle(C.pin, (c, id, on) => managerOf(c).setPinned(asId(id), asBoolean(on)));
  handle(C.remove, (c, id) => removeExtension(c, asId(id)));
  handle(C.options, (c, id) => c.openExtensionOptions(asId(id)));
  handle(C.update, (c, id) => managerOf(c).prepareUpdate(asId(id)));
  handle(C.activate, (c, id, anchor) => c.activateExtension(asId(id), asAnchor(anchor)));
  handle(C.menu, (c, id, anchor) => popupExtensionMenu(c, id === null ? null : asId(id), asAnchor(anchor)));
}

export async function removeExtension(c: BrowserWindowController, id: string): Promise<boolean> {
  const manager = managerOf(c);
  const item = manager.list().find((i) => i.id === id);
  if (!item || !(await confirm(c.window, `Gỡ "${item.name}"?`, 'Dữ liệu và cài đặt của tiện ích cũng bị xóa.', 'Gỡ'))) return false;
  await manager.remove(id);
  return true;
}
