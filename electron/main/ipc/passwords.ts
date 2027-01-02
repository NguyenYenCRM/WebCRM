import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, dialog, type BaseWindow } from 'electron';
import { PASSWORD_ANSWERS, PASSWORD_CHANNELS as C, type PasswordInput, type PasswordList } from '../../../shared/passwords';
import type { BrowserWindowController } from '../browser-window';
import type { ProfileContext } from '../data-port';
import { confirm } from '../library-actions';
import { readPasswords, writePasswords } from '../passwords/csv';
import type { PasswordManager } from '../passwords/password-manager';
import { requireOwner, type AuthPurpose } from '../passwords/system-auth';
import { generatePassword, siteOf } from '../passwords/rules';
import { canStore, exportEntries, importEntries, inspect, MAX_PASSWORD, saveByHand, unseal } from '../passwords/vault';
import type { Handle } from './library';
import { asInteger, asOneOf, asRecord, asString } from './validate';

const USERNAME = 500;
const CSV_FILTER = [{ name: 'Mật khẩu CSV', extensions: ['csv'] }];
const MAX_IMPORT_BYTES = 20_000_000;
/** Xác nhận ở nút Sửa còn dùng được cho lần lưu ngay sau đó trong khoảng này. */
const EDIT_MS = 10 * 60_000;
const asId = (value: unknown): number => asInteger(value, 1, Number.MAX_SAFE_INTEGER);

function asInput(value: unknown): PasswordInput {
  const r = asRecord(value);
  return {
    address: asString(r['address'], 2000), username: asString(r['username'], USERNAME),
    ...(r['id'] === undefined ? {} : { id: asId(r['id']) }),
    ...(r['password'] === undefined ? {} : { password: asString(r['password'], MAX_PASSWORD) })
  };
}

function list({ store }: ProfileContext): PasswordList {
  const items = store.passwords.list().map(({ id, origin, username, updatedAt }) => {
    const { host } = new URL(origin);
    const site = siteOf(origin);
    const icon = [host, site, `www.${site}`].reduce<string | null>((found, h) => found ?? store.siteIcons.get(h), null);
    return { id, origin, host, site, username, updatedAt, icon };
  });
  return { items, never: store.passwords.neverList(), available: canStore() };
}

export function registerPasswordsIpc(handle: Handle, manager: PasswordManager): void {
  const withTab = (c: BrowserWindowController, run: (contents: Electron.WebContents) => void): void => {
    const tab = c.tabs.activeTab;
    if (tab && !tab.destroyed) run(tab.contents);
  };
  const open = async (c: BrowserWindowController, id: unknown, purpose: AuthPurpose): Promise<string | null> => {
    const record = c.profile.store.passwords.get(asId(id));
    if (!(await requireOwner(c.window, purpose))) return null;
    const password = unseal(record);
    if (password === null) throw new Error('Không mở khóa được mật khẩu này. Khóa của hệ điều hành có thể đã đổi.');
    return password;
  };

  let editing: { profile: ProfileContext; id: number; until: number } | null = null;
  const mayEdit = ({ profile }: BrowserWindowController, id: number): boolean => editing?.profile === profile && editing.id === id && Date.now() < editing.until;

  handle(C.list, (c) => list(c.profile));
  handle(C.reveal, (c, id) => open(c, id, 'view'));
  handle(C.copy, async (c, id) => {
    const password = await open(c, id, 'copy');
    if (password !== null) manager.copy(password);
    return password !== null;
  });
  handle(C.edit, async (c, value) => {
    const { id } = c.profile.store.passwords.get(asId(value));
    if (!(await requireOwner(c.window, 'edit'))) return false;
    editing = { profile: c.profile, id, until: Date.now() + EDIT_MS };
    return true;
  });
  handle(C.save, async (c, value) => {
    const input = asInput(value);
    // Đổi địa chỉ của tài khoản đã lưu là đưa được mật khẩu cho trang khác, nên cũng phải là chủ máy.
    if (input.id !== undefined && !mayEdit(c, input.id) && !(await requireOwner(c.window, 'edit'))) throw new Error('Chưa lưu, vì mật khẩu đăng nhập máy chưa được xác nhận.');
    saveByHand(c.profile.store, input);
    if (input.id !== undefined) editing = null;
    c.libraryChanged('passwords');
  });
  handle(C.remove, async (c, value) => {
    const { id, origin, username } = c.profile.store.passwords.get(asId(value));
    const account = username ? `của ${username} ` : '';
    if (!(await confirm(c.window, `Xóa mật khẩu ${account}ở ${new URL(origin).host}?`, 'Tài khoản trên website vẫn còn, chỉ bản lưu trong WebCRM bị xóa.', 'Xóa'))) return false;
    c.profile.store.passwords.delete(id);
    c.libraryChanged('passwords');
    return true;
  });
  handle(C.allowSite, (c, origin) => {
    c.profile.store.passwords.setNever(asString(origin, 2000), false);
    c.libraryChanged('passwords');
  });
  handle(C.check, (c) => inspect(c.profile.store));
  handle(C.generate, () => generatePassword());
  handle(C.importCsv, async (c) => {
    const message = await importCsv(c.window, c.profile);
    if (message) c.libraryChanged('passwords');
    return message;
  });
  handle(C.exportCsv, (c) => exportCsv(c.window, c.profile));

  handle(C.answer, (c, id, answer, username) => {
    withTab(c, (contents) => manager.answer(contents, asString(id, 64), asOneOf(answer, PASSWORD_ANSWERS), asString(username, USERNAME).trim()));
    c.command('focus-page');
  });
  handle(C.fill, (c, id) => {
    withTab(c, (contents) => manager.fill(contents, asId(id)));
    c.command('focus-page');
  });
  handle(C.fillGenerated, (c) => {
    withTab(c, (contents) => manager.fillGenerated(contents));
    c.command('focus-page');
  });
  handle(C.closePicker, (c) => {
    withTab(c, (contents) => manager.closePicker(contents));
    c.command('focus-page');
  });
}

async function importCsv(window: BaseWindow, { store }: ProfileContext): Promise<string | null> {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: CSV_FILTER });
  const file = filePaths[0];
  if (canceled || !file) return null;
  if ((await stat(file)).size > MAX_IMPORT_BYTES) throw new Error('File mật khẩu quá lớn.');
  const entries = readPasswords(await readFile(file, 'utf8'));
  if (!entries) throw new Error('File này không phải danh sách mật khẩu. Hãy chọn file CSV xuất từ Edge, Chrome, Cốc Cốc hoặc Firefox.');
  const { added, same, different, skipped } = importEntries(store, entries);
  const parts = [`Đã nhập ${added} mật khẩu.`];
  if (same) parts.push(`${same} tài khoản đã có sẵn.`);
  if (different) parts.push(`${different} tài khoản có mật khẩu khác trong file, WebCRM giữ mật khẩu đang lưu.`);
  if (skipped) parts.push(`${skipped} dòng không dùng được.`);
  parts.push('Hãy xóa file CSV đi, vì ai mở file cũng đọc được mật khẩu.');
  return parts.join(' ');
}

async function exportCsv(window: BaseWindow, { store }: ProfileContext): Promise<string | null> {
  const detail = 'Mật khẩu trong file này không được mã hóa: ai mở file cũng đọc được. Dùng xong hãy xóa file.';
  if (!(await confirm(window, 'Xuất mọi mật khẩu ra một file?', detail, 'Xuất')) || !(await requireOwner(window, 'export'))) return null;
  const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: join(app.getPath('documents'), 'mat-khau-webcrm.csv'), filters: CSV_FILTER });
  if (canceled || !filePath) return null;
  const { entries, unreadable } = exportEntries(store);
  await writeFile(filePath, writePasswords(entries), { encoding: 'utf8', mode: 0o600 });
  return `Đã xuất ${entries.length} mật khẩu ra ${filePath}.${unreadable ? ` ${unreadable} mật khẩu không mở khóa được nên không có trong file.` : ''}`;
}
