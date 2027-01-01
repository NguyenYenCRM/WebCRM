import { app, clipboard, Menu, MenuItem, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { buildSearchUrl, resolveInput } from '../../shared/address';
import type { Anchor } from '../../shared/extensions';
import type { FolderItem, NodeRef } from '../../shared/library';
import { findFolder, toFolderItem } from './bookmark-view';
import type { BrowserWindowController } from './browser-window';
import { isWebUrl } from './navigation-manager';
import type { ShortcutAction } from './shortcuts';
import type { Tab } from './tab';
import { PERSON_FIELDS, PERSON_LABELS } from '../../shared/tools';
import { fillPage, listPeople } from './tools/autofill';
import { maySleep } from './tools/tab-sleeper';

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' };

/** Chỉ hiển thị phím tắt; việc bắt phím do shortcuts.ts đảm nhiệm nên không đăng ký lần hai. */
function hint(accelerator: string): MenuItemConstructorOptions {
  return { accelerator, registerAccelerator: false };
}

function popup(controller: BrowserWindowController, template: MenuItemConstructorOptions[]): void {
  Menu.buildFromTemplate(template).popup({ window: controller.window });
}

export function popupMainMenu(controller: BrowserWindowController): void {
  const mac = process.platform === 'darwin';
  const site = controller.hasWebsite;
  const zoom = controller.tabs.activeTab?.zoom ?? 100;
  popup(controller, [
    { label: 'Tab mới', ...hint('CmdOrCtrl+T'), click: () => controller.command('new-tab') },
    { label: 'Cửa sổ mới', ...hint('CmdOrCtrl+N'), click: () => controller.command('new-window') },
    { label: 'Cửa sổ riêng tư mới', ...hint('CmdOrCtrl+Shift+N'), click: () => controller.command('new-private-window') },
    {
      label: 'Khôi phục tab vừa đóng', ...hint('CmdOrCtrl+Shift+T'),
      enabled: controller.profile.data.closedTabCount() > 0, click: () => controller.command('restore-tab')
    },
    { label: 'Mở file PDF…', ...hint('CmdOrCtrl+O'), click: () => controller.command('open-pdf') },
    SEPARATOR,
    { label: 'Tìm tab…', ...hint('CmdOrCtrl+Shift+A'), click: () => controller.sendUiEvent('search-tabs') },
    { label: 'Chia đôi màn hình', type: 'checkbox', checked: controller.isSplit, click: () => controller.command('toggle-split') },
    { label: 'Đóng tất cả tab', click: () => controller.tabs.closeAll() },
    SEPARATOR,
    { label: 'Lưu trang này vào dấu trang', ...hint('CmdOrCtrl+D'), click: () => controller.sendUiEvent('edit-bookmark') },
    { label: 'Quản lý dấu trang', ...hint('CmdOrCtrl+Shift+O'), click: () => controller.sendUiEvent('panel-bookmarks') },
    {
      label: 'Hiện thanh dấu trang', type: 'checkbox', ...hint('CmdOrCtrl+Shift+B'),
      checked: controller.profile.prefs.get('bookmarks.showBar'), click: () => controller.command('toggle-bookmarks-bar')
    },
    { label: 'Lịch sử', ...hint(process.platform === 'darwin' ? 'Cmd+Y' : 'Ctrl+H'), click: () => controller.sendUiEvent('panel-history') },
    { label: 'Tải xuống', ...hint('CmdOrCtrl+J'), click: () => controller.sendUiEvent('panel-downloads') },
    { label: 'Trợ lý AI', ...hint('CmdOrCtrl+Shift+Y'), click: () => controller.sendUiEvent('panel-ai') },
    { label: 'Mật khẩu', click: () => controller.sendUiEvent('open-passwords') },
    { label: 'Tiện ích mở rộng', click: () => controller.sendUiEvent('open-extensions') },
    SEPARATOR,
    {
      label: 'Xóa dữ liệu duyệt web…', ...hint(process.platform === 'darwin' ? 'Cmd+Shift+Backspace' : 'Ctrl+Shift+Delete'),
      click: () => controller.sendUiEvent('open-clear-data')
    },
    SEPARATOR,
    { label: 'Thu phóng', submenu: [
      { label: `Phóng to (đang ở ${zoom}%)`, ...hint('CmdOrCtrl+Plus'), enabled: site, click: () => controller.command('zoom-in') },
      { label: 'Thu nhỏ', ...hint('CmdOrCtrl+-'), enabled: site, click: () => controller.command('zoom-out') },
      { label: 'Về 100%', ...hint('CmdOrCtrl+0'), enabled: site && zoom !== 100, click: () => controller.command('zoom-reset') }
    ] },
    { label: 'Tìm trong trang…', ...hint('CmdOrCtrl+F'), enabled: site, click: () => controller.sendUiEvent('open-find') },
    { label: controller.translationLabel ?? 'Dịch trang này', enabled: controller.translationLabel !== null, click: () => controller.toggleTranslation() },
    { label: 'Chế độ đọc', type: 'checkbox', checked: Boolean(controller.tabs.activeTab?.reader), ...hint(mac ? 'Cmd+Alt+R' : 'F9'), enabled: site, click: () => controller.command('toggle-reader') },
    { label: 'Chụp ảnh trang', enabled: site && !controller.tabs.activeTab?.reader, submenu: [
      { label: 'Phần đang xem…', ...hint('CmdOrCtrl+Shift+S'), click: () => controller.command('screenshot-visible') },
      { label: 'Cả trang…', click: () => controller.command('screenshot-whole') },
      { label: 'Sao chép phần đang xem', click: () => controller.command('screenshot-copy') }
    ] },
    { label: 'Đưa video ra cửa sổ nổi', enabled: site, click: () => controller.command('toggle-pip') },
    { label: 'In…', ...hint('CmdOrCtrl+P'), enabled: site, click: () => controller.command('print') },
    { label: 'Lưu thành PDF…', enabled: site, click: () => controller.command('save-pdf') },
    { label: 'Toàn màn hình', type: 'checkbox', checked: controller.window.isFullScreen(), ...hint(mac ? 'Ctrl+Cmd+F' : 'F11'), click: () => controller.command('toggle-fullscreen') },
    { label: 'Dành cho nhà phát triển', submenu: [
      { label: 'Xem mã nguồn trang', ...hint(mac ? 'Cmd+Alt+U' : 'Ctrl+U'), enabled: site, click: () => controller.command('view-source') },
      { label: 'Công cụ nhà phát triển', ...hint(mac ? 'Cmd+Alt+I' : 'F12'), enabled: site && controller.profile.prefs.get('tools.devTools'), click: () => controller.command('toggle-dev-tools') }
    ] },
    SEPARATOR,
    { label: 'Cài đặt', ...hint('CmdOrCtrl+,'), click: () => controller.command('open-settings') },
    { label: `WebCRM ${app.getVersion()}`, enabled: false },
    { label: 'Thoát WebCRM', click: () => app.quit() }
  ]);
}

export function popupProfileMenu(controller: BrowserWindowController, email: string | null): void {
  const { profile, profiles } = controller;
  popup(controller, [
    ...profiles.list().map(({ id, name }): MenuItemConstructorOptions => ({
      label: menuText(name), type: 'radio', checked: !profile.isPrivate && id === profile.id, click: () => controller.openProfile(id)
    })),
    SEPARATOR,
    { label: email ? menuText(`Tài khoản: ${email}`) : 'Đăng nhập và đồng bộ…', click: () => controller.sendUiEvent('open-sync') },
    { label: 'Quản lý hồ sơ…', click: () => controller.sendUiEvent('open-profiles') },
    { label: 'Cửa sổ riêng tư mới', ...hint('CmdOrCtrl+Shift+N'), click: () => controller.command('new-private-window') }
  ]);
}

const editGroup = (controller: BrowserWindowController, id: string | null): void => {
  if (id) controller.sendUiEvent(`edit-group:${id}`);
};

export function popupGroupMenu(controller: BrowserWindowController, id: string): void {
  const { tabs } = controller;
  const group = tabs.groups.find((g) => g.id === id);
  if (!group) return;
  popup(controller, [
    { label: 'Đổi tên và màu…', click: () => editGroup(controller, id) },
    { label: group.collapsed ? 'Mở rộng nhóm' : 'Thu gọn nhóm', click: () => tabs.toggleGroup(id) },
    { label: 'Tab mới trong nhóm', click: () => tabs.create({ group: id }) },
    SEPARATOR,
    { label: 'Bỏ nhóm, giữ các tab', click: () => tabs.ungroup(id) },
    { label: 'Đóng cả nhóm', click: () => tabs.closeGroup(id) }
  ]);
}

export function popupTabMenu(controller: BrowserWindowController, tab: Tab): void {
  const { tabs } = controller;
  const others = tabs.groups.filter((g) => g.id !== tab.group);
  popup(controller, [
    { label: 'Tải lại', click: () => tab.reload() },
    { label: 'Nhân bản tab', click: () => tabs.duplicate(tab) },
    { label: tab.pinned ? 'Bỏ ghim tab' : 'Ghim tab', click: () => tabs.setPinned(tab, !tab.pinned) },
    { label: tab.contents.isAudioMuted() ? 'Bật tiếng tab' : 'Tắt tiếng tab', click: () => tab.toggleMute() },
    { label: 'Cho tab ngủ', enabled: maySleep(controller, tab), click: () => tabs.sleep(tab) },
    SEPARATOR,
    others.length
      ? { label: 'Thêm vào nhóm', submenu: [
        { label: 'Nhóm mới…', click: () => editGroup(controller, tabs.addToGroup(tab)) },
        SEPARATOR,
        ...others.map((g): MenuItemConstructorOptions => ({ label: menuText(g.name) || 'Nhóm chưa đặt tên', click: () => tabs.addToGroup(tab, g.id) }))
      ] }
      : { label: 'Thêm vào nhóm mới…', click: () => editGroup(controller, tabs.addToGroup(tab)) },
    { label: 'Đưa ra khỏi nhóm', enabled: tab.group !== null, click: () => tabs.removeFromGroup(tab) },
    controller.isSplit && controller.isShown(tab)
      ? { label: 'Thôi chia đôi màn hình', click: () => controller.split() }
      : { label: 'Đặt cạnh tab đang mở', enabled: tab !== tabs.activeTab, click: () => controller.split(tab) },
    SEPARATOR,
    { label: 'Đóng tab', ...hint('CmdOrCtrl+W'), click: () => tabs.close(tab) },
    {
      label: 'Đóng các tab khác', enabled: tabs.all.some((t) => t !== tab && !t.pinned), click: () => tabs.closeOthers(tab)
    },
    {
      label: 'Khôi phục tab vừa đóng', ...hint('CmdOrCtrl+Shift+T'),
      enabled: controller.profile.data.closedTabCount() > 0, click: () => controller.command('restore-tab')
    }
  ]);
}

const CLIPBOARD_WAIT_MS = 500;
const MAX_PASTE = 10_000;

/** Chữ đang được sao chép. Trên Linux ứng dụng giữ nó có thể không trả lời, nên không chờ lâu. */
async function copiedText(): Promise<string> {
  const text = await Promise.race([
    Promise.resolve(clipboard.readText()).catch(() => ''),
    new Promise<string>((done) => setTimeout(done, CLIPBOARD_WAIT_MS, ''))
  ]);
  return text.length <= MAX_PASTE ? text.trim() : '';
}

/** Mục mở thẳng địa chỉ vừa sao chép ở nơi khác. `search`: chữ thường thì đem đi tìm. */
async function pasteAndGo(controller: BrowserWindowController, search: boolean): Promise<MenuItemConstructorOptions[]> {
  const text = await copiedText();
  const target = resolveInput(text);
  if (!target || (target.kind === 'url' ? !isWebUrl(target.url) : !search)) return [];
  return [{
    label: target.kind === 'url' ? 'Dán và mở địa chỉ' : 'Dán và tìm kiếm',
    click: () => {
      controller.sendUiEvent('reset-address');
      controller.navigate(text);
    }
  }];
}

/** Gọi thẳng lệnh của trang được bấm, không dựa vào việc hệ điều hành còn nhớ ô nào đang được chọn khi menu mở. */
function editItems(contents: WebContents, { editFlags }: ContextMenuParams): MenuItemConstructorOptions[] {
  return [
    { label: 'Hoàn tác', ...hint('CmdOrCtrl+Z'), enabled: editFlags.canUndo, click: () => contents.undo() },
    { label: 'Cắt', ...hint('CmdOrCtrl+X'), enabled: editFlags.canCut, click: () => contents.cut() },
    { label: 'Sao chép', ...hint('CmdOrCtrl+C'), enabled: editFlags.canCopy, click: () => contents.copy() },
    { label: 'Dán', ...hint('CmdOrCtrl+V'), enabled: editFlags.canPaste, click: () => contents.paste() },
    { label: 'Chọn tất cả', ...hint('CmdOrCtrl+A'), enabled: editFlags.canSelectAll, click: () => contents.selectAll() }
  ];
}

/** Chuột phải trong giao diện của WebCRM: thanh địa chỉ, các ô nhập và chỗ trống của trang tab mới. */
export async function popupUiMenu(controller: BrowserWindowController, params: ContextMenuParams, area: 'top' | 'newtab' | 'other'): Promise<void> {
  const { webContents } = controller.ui;
  let items: MenuItemConstructorOptions[] = [];
  if (params.isEditable) {
    items = editItems(webContents, params);
    if (area === 'top') items.splice(4, 0, ...(await pasteAndGo(controller, true)));
  } else if (params.selectionText.trim()) {
    items = [{ label: 'Sao chép', ...hint('CmdOrCtrl+C'), click: () => webContents.copy() }];
  } else if (area === 'newtab') {
    items = await pasteAndGo(controller, false);
  }
  if (items.length && !controller.window.isDestroyed()) popup(controller, items);
}

/** Thông tin của người dùng chỉ vào trang khi họ tự chọn ở menu này. */
function personItems(controller: BrowserWindowController, tab: Tab, { frame }: ContextMenuParams): MenuItemConstructorOptions {
  const people = listPeople(controller.profile.store);
  const manage: MenuItemConstructorOptions = { label: people.length ? 'Sửa thông tin…' : 'Thêm thông tin của bạn…', click: () => controller.sendUiEvent('open-autofill') };
  return { label: 'Điền thông tin của tôi', submenu: [
    ...people.map((person): MenuItemConstructorOptions => ({
      label: menuText(person.name || person.email || person.phone || 'Chưa có tên'),
      submenu: [
        {
          label: 'Điền cả biểu mẫu', enabled: !frame || frame === tab.contents.mainFrame,
          click: () => void fillPage(tab.contents, person).then((count) => {
            if (!count) controller.notify('Không nhận ra ô nào còn trống để điền. Bạn có thể điền từng mục ở cùng menu này.');
          }, () => controller.notify('Không điền được trang này.'))
        },
        SEPARATOR,
        ...PERSON_FIELDS.filter((f) => person[f]).map((f): MenuItemConstructorOptions => ({
          label: `${PERSON_LABELS[f]}: ${menuText(person[f])}`, click: () => void tab.contents.insertText(person[f])
        }))
      ]
    })),
    ...(people.length ? [SEPARATOR] : []),
    manage
  ] };
}

export async function popupPageMenu(controller: BrowserWindowController, tab: Tab, params: ContextMenuParams): Promise<void> {
  const paste = params.isEditable ? [] : await pasteAndGo(controller, false);
  if (tab.destroyed || controller.window.isDestroyed()) return;
  const items: MenuItemConstructorOptions[] = [];
  const { linkURL, selectionText, isEditable } = params;

  if (isWebUrl(linkURL)) {
    items.push(
      { label: 'Mở liên kết trong tab mới', click: () => controller.openUrl(linkURL, 'background', tab) },
      { label: 'Mở liên kết trong cửa sổ mới', click: () => controller.openUrl(linkURL, 'window', tab) },
      { label: 'Mở liên kết trong cửa sổ riêng tư', click: () => controller.openPrivate(linkURL) },
      { label: 'Tải liên kết xuống', click: () => tab.contents.downloadURL(linkURL) },
      { label: 'Sao chép địa chỉ liên kết', click: () => void clipboard.writeText(linkURL) },
      SEPARATOR
    );
  }
  if (params.mediaType === 'image' && isWebUrl(params.srcURL)) {
    items.push({ label: 'Tải ảnh xuống', click: () => tab.contents.downloadURL(params.srcURL) }, SEPARATOR);
  }
  if (isEditable) {
    items.push(...editItems(tab.contents, params), SEPARATOR, personItems(controller, tab, params), SEPARATOR);
  } else if (selectionText.trim()) {
    const { engines, defaultId } = controller.profile.data.listEngines();
    const engine = engines.find((e) => e.id === defaultId) ?? engines[0];
    const query = selectionText.trim().slice(0, 500);
    items.push({ label: 'Sao chép', ...hint('CmdOrCtrl+C'), click: () => tab.contents.copy() });
    if (engine) {
      items.push({
        label: `Tìm bằng ${engine.name}`,
        click: () => controller.openUrl(buildSearchUrl(engine.searchUrl, query), 'foreground', tab)
      });
    }
    items.push({ label: 'Hỏi AI về đoạn đã chọn', click: () => controller.askAiAbout(selectionText) }, SEPARATOR);
  }
  const extensionItems = controller.profile.extensions?.menuItems(tab.contents, params) ?? [];
  const { canGoBack, canGoForward } = tab.state();
  items.push(
    { label: 'Quay lại', enabled: canGoBack, click: () => tab.back() },
    { label: 'Tiến tới', enabled: canGoForward, click: () => tab.forward() },
    { label: 'Tải lại', click: () => tab.reload() },
    SEPARATOR,
    ...(controller.translationLabel ? [{ label: controller.translationLabel, click: () => controller.toggleTranslation() }] : []),
    ...paste,
    { label: 'Sao chép địa chỉ trang', click: () => void clipboard.writeText(tab.currentUrl) },
    { label: 'In…', click: () => controller.command('print') },
    { label: 'Lưu thành PDF…', click: () => controller.command('save-pdf') },
    { label: 'Xem mã nguồn trang', enabled: isWebUrl(tab.currentUrl), click: () => controller.command('view-source') }
  );
  if (controller.profile.prefs.get('tools.devTools')) {
    items.push({
      label: 'Kiểm tra phần tử',
      click: () => {
        if (!tab.contents.isDevToolsOpened()) tab.contents.openDevTools({ mode: 'detach' });
        tab.contents.inspectElement(params.x, params.y);
      }
    });
  }
  const menu = Menu.buildFromTemplate(items);
  if (extensionItems.length) menu.append(new MenuItem(SEPARATOR));
  for (const item of extensionItems) menu.append(item);
  menu.popup({ window: controller.window });
}

/** Chuột phải trên trang AI trong bảng trợ lý; các mục về tab đang mở (in, lưu PDF, dịch) không có ở đây. */
export function popupSiteMenu(controller: BrowserWindowController, tab: Tab, params: ContextMenuParams): void {
  const { linkURL, selectionText, isEditable } = params;
  popup(controller, [
    ...(isWebUrl(linkURL) ? [
      { label: 'Mở liên kết trong tab mới', click: () => controller.navigate(linkURL, true) },
      { label: 'Sao chép địa chỉ liên kết', click: () => void clipboard.writeText(linkURL) },
      SEPARATOR
    ] : []),
    ...(isEditable ? [...editItems(tab.contents, params), SEPARATOR]
      : selectionText.trim() ? [{ label: 'Sao chép', ...hint('CmdOrCtrl+C'), click: () => tab.contents.copy() }, SEPARATOR] : []),
    { label: 'Quay lại', enabled: tab.state().canGoBack, click: () => tab.back() },
    { label: 'Tải lại', click: () => tab.reload() }
  ]);
}

/** Không có `id`: danh sách mọi tiện ích đang bật, mở từ nút hình mảnh ghép. */
export function popupExtensionMenu(controller: BrowserWindowController, id: string | null, anchor: Anchor): void {
  const { extensions } = controller.profile;
  if (!extensions) return;
  const manage: MenuItemConstructorOptions = { label: 'Quản lý tiện ích…', click: () => controller.sendUiEvent('open-extensions') };
  const list = extensions.list().filter((i) => i.enabled);
  const item = list.find((i) => i.id === id);
  if (!item) {
    return popup(controller, [
      ...list.map((i): MenuItemConstructorOptions => ({ label: menuText(i.name), click: () => controller.activateExtension(i.id, anchor) })),
      ...(list.length ? [SEPARATOR] : []),
      manage
    ]);
  }
  popup(controller, [
    { label: menuText(item.name), enabled: false },
    SEPARATOR,
    { label: 'Tùy chọn', enabled: item.hasOptions, click: () => controller.openExtensionOptions(item.id) },
    { label: 'Hiện nút trên thanh công cụ', type: 'checkbox', checked: item.pinned, click: () => extensions.setPinned(item.id, !item.pinned) },
    manage
  ]);
}

function folderEntries(controller: BrowserWindowController, folder: FolderItem): MenuItemConstructorOptions[] {
  if (folder.children.length === 0) return [{ label: '(Trống)', enabled: false }];
  return folder.children.map((node) =>
    node.type === 'folder'
      ? { label: menuText(node.title), submenu: folderEntries(controller, node) }
      : { label: menuText(node.title), click: () => controller.navigate(node.url) }
  );
}

/** Trong nhãn menu, "&" là ký hiệu phím tắt nên phải nhân đôi. */
function menuText(title: string): string {
  return (title.length > 60 ? `${title.slice(0, 59)}…` : title).replaceAll('&', '&&');
}

export function popupFolderMenu(controller: BrowserWindowController, folderId: number): void {
  const folder = findFolder(controller.profile.store.bookmarks.tree().map(toFolderItem), folderId);
  if (folder) popup(controller, folderEntries(controller, folder));
}

export function popupBookmarkMenu(controller: BrowserWindowController, node: NodeRef): void {
  const { bookmarks } = controller.profile.store;
  const edit: MenuItemConstructorOptions[] = [
    { label: 'Sửa…', click: () => controller.sendUiEvent(`edit-node:${node.type}:${node.id}`) },
    { label: 'Quản lý dấu trang', click: () => controller.sendUiEvent('panel-bookmarks') }
  ];
  if (node.type === 'folder') return popup(controller, edit);
  const { url } = bookmarks.get(node.id);
  popup(controller, [
    { label: 'Mở trong tab mới', click: () => controller.navigate(url, true) },
    { label: 'Mở trong cửa sổ mới', click: () => controller.openInWindow(url) },
    SEPARATOR,
    ...edit,
    SEPARATOR,
    {
      label: 'Xóa',
      click: () => {
        bookmarks.delete(node);
        controller.libraryChanged('bookmarks');
      }
    }
  ]);
}

/**
 * macOS cần thanh menu hệ thống để Cmd+C/V/Q hoạt động và để dùng phím tắt khi
 * không có trang nào được chọn. Windows/Linux không hiện thanh menu.
 */
export function installApplicationMenu(run: (action: ShortcutAction) => void): void {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  const item = (label: string, accelerator: string, type: Exclude<ShortcutAction['type'], 'tab-number'>): MenuItemConstructorOptions => ({
    label, accelerator, click: () => run({ type })
  });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      {
        label: 'Tệp',
        submenu: [
          item('Tab mới', 'Cmd+T', 'new-tab'),
          item('Cửa sổ mới', 'Cmd+N', 'new-window'),
          item('Cửa sổ riêng tư mới', 'Cmd+Shift+N', 'new-private-window'),
          item('Khôi phục tab vừa đóng', 'Cmd+Shift+T', 'restore-tab'),
          item('Mở địa chỉ', 'Cmd+L', 'focus-address'),
          item('Mở file PDF…', 'Cmd+O', 'open-pdf'),
          SEPARATOR,
          item('In…', 'Cmd+P', 'print'),
          item('Cài đặt', 'Cmd+,', 'open-settings'),
          SEPARATOR,
          item('Đóng tab', 'Cmd+W', 'close-tab')
        ]
      },
      { label: 'Sửa', role: 'editMenu' },
      {
        label: 'Xem',
        submenu: [
          item('Tải lại', 'Cmd+R', 'reload'),
          item('Chế độ đọc', 'Cmd+Alt+R', 'toggle-reader'),
          item('Tìm tab…', 'Cmd+Shift+A', 'search-tabs'),
          item('Tìm trong trang…', 'Cmd+F', 'open-find'),
          item('Trợ lý AI', 'Cmd+Shift+Y', 'panel-ai'),
          item('Phóng to', 'Cmd+Plus', 'zoom-in'),
          item('Thu nhỏ', 'Cmd+-', 'zoom-out'),
          item('Về 100%', 'Cmd+0', 'zoom-reset'),
          item('Toàn màn hình', 'Ctrl+Cmd+F', 'toggle-fullscreen'),
          item('Công cụ nhà phát triển', 'Cmd+Alt+I', 'toggle-dev-tools'),
          SEPARATOR,
          item('Quay lại', 'Cmd+[', 'back'),
          item('Tiến tới', 'Cmd+]', 'forward'),
          item('Tab tiếp theo', 'Ctrl+Tab', 'next-tab'),
          item('Tab trước', 'Ctrl+Shift+Tab', 'previous-tab')
        ]
      },
      {
        label: 'Dấu trang',
        submenu: [
          item('Lưu trang này', 'Cmd+D', 'edit-bookmark'),
          item('Quản lý dấu trang', 'Cmd+Shift+O', 'panel-bookmarks'),
          item('Hiện hoặc ẩn thanh dấu trang', 'Cmd+Shift+B', 'toggle-bookmarks-bar'),
          SEPARATOR,
          item('Lịch sử', 'Cmd+Y', 'panel-history'),
          item('Tải xuống', 'Cmd+J', 'panel-downloads'),
          item('Xóa dữ liệu duyệt web…', 'Cmd+Shift+Backspace', 'open-clear-data')
        ]
      },
      { label: 'Cửa sổ', role: 'windowMenu' }
    ])
  );
}
