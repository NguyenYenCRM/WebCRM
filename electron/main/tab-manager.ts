import { randomUUID } from 'node:crypto';
import type { NavigationEntry, WebContents } from 'electron';
import { GROUP_COLORS, type TabGroup } from '../../shared/tools';
import type { TabState } from '../../shared/types';
import type { ClosedTab, SavedWindow } from './data-port';
import { internalPage } from './internal-pages';
import type { Target } from './navigation-manager';
import { Tab, type TabHost } from './tab';

export interface CreateTabOptions {
  target?: Target;
  history?: { entries: NavigationEntry[]; index: number };
  /** Khôi phục nhưng chưa tải cho tới khi được chuyển sang. */
  asleepTitle?: string;
  asleepIcon?: string | null;
  adopted?: WebContents;
  /** Vào nhóm này nếu nhóm còn tồn tại. */
  group?: string | null;
  activate?: boolean;
  pinned?: boolean;
  position?: number;
}

export interface TabManagerEvents {
  onAttach(tab: Tab): void;
  onDetach(tab: Tab): void;
  onActivated(tab: Tab): void;
  onEmpty(): void;
  onChange(): void;
}

/** Danh sách tab của MỘT cửa sổ: thứ tự, tab đang mở, ghim, đóng và khôi phục. */
export class TabManager {
  private tabs: Tab[] = [];
  private active: Tab | null = null;
  private groupList: TabGroup[] = [];
  private restoring = false;
  private closingSnapshots = new WeakMap<Tab, ClosedTab>();

  constructor(private host: TabHost, private events: TabManagerEvents) {}

  get activeTab(): Tab | null {
    return this.active;
  }

  get all(): readonly Tab[] {
    return this.tabs;
  }

  get(id: string): Tab | undefined {
    return this.tabs.find((t) => t.id === id);
  }

  states(): TabState[] {
    return this.tabs.filter((t) => !t.destroyed).map((t) => t.state());
  }

  create(options: CreateTabOptions = {}): Tab {
    const tab = new Tab(this.host, options.adopted);
    tab.pinned = options.pinned ?? false;
    const group = options.group && !tab.pinned && this.groupList.some((g) => g.id === options.group) ? options.group : null;
    const at = this.clampPosition(tab.pinned, options.position ?? (group ? this.groupEnd(group) : this.tabs.length));
    this.tabs.splice(at, 0, tab);
    tab.group = group;
    this.settle(tab);
    this.events.onAttach(tab);
    if (options.history && options.asleepTitle !== undefined) {
      tab.restoreAsleep(options.history.entries, options.history.index, options.asleepTitle, options.asleepIcon);
    } else if (options.history) tab.restore(options.history.entries, options.history.index);
    else if (options.target) tab.load(options.target);
    else if (!options.adopted) tab.loadNewTab();
    if (options.activate !== false) this.activate(tab);
    else this.events.onChange();
    return tab;
  }

  activate(tab: Tab): void {
    if (this.active && this.active !== tab) this.active.seenAt = Date.now();
    this.active = tab;
    const group = this.groupOf(tab);
    if (group?.collapsed) this.change(group.id, { collapsed: false });
    tab.wake();
    this.events.onActivated(tab);
    this.events.onChange();
  }

  activateOffset(offset: number): void {
    const shown = this.tabs.filter((t) => t === this.active || !this.groupOf(t)?.collapsed);
    if (!this.active || shown.length < 2) return;
    const index = shown.indexOf(this.active) + offset;
    this.activate(shown[(index + shown.length) % shown.length]!);
  }

  /** Phím 1..8 chọn theo thứ tự, phím 9 chọn tab cuối. */
  activateNumber(n: number): void {
    const tab = n === 9 ? this.tabs.at(-1) : this.tabs[n - 1];
    if (tab) this.activate(tab);
  }

  move(tab: Tab, index: number): void {
    const from = this.tabs.indexOf(tab);
    if (from < 0) return;
    this.tabs.splice(from, 1);
    this.tabs.splice(this.clampPosition(tab.pinned, index), 0, tab);
    this.settle(tab);
    this.events.onChange();
  }

  setPinned(tab: Tab, pinned: boolean): void {
    if (tab.pinned === pinned) return;
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    tab.pinned = pinned;
    tab.group = null;
    this.tabs.splice(this.pinnedCount(), 0, tab);
    this.settle(tab);
    this.events.onChange();
  }

  duplicate(tab: Tab): Tab {
    const { entries, index } = tab.snapshot(0);
    return this.create({ history: { entries, index }, pinned: tab.pinned, group: tab.group, position: this.tabs.indexOf(tab) + 1 });
  }

  close(tab: Tab): void {
    if (tab.destroyed) return;
    // Lịch sử điều hướng phải chụp trước khi webContents bị hủy.
    this.closingSnapshots.set(tab, tab.snapshot(this.tabs.indexOf(tab)));
    tab.requestClose();
  }

  closeOthers(keep: Tab): void {
    this.activate(keep);
    for (const tab of [...this.tabs]) if (tab !== keep && !tab.pinned) this.close(tab);
  }

  /** Đóng tất cả tab và để lại một tab mới trống. */
  closeAll(): void {
    const old = [...this.tabs];
    this.create();
    for (const tab of old) this.close(tab);
  }

  restoreClosed(id?: number): void {
    const closed = this.host.profile.data.popClosedTab(id);
    if (!closed) return;
    this.create({ history: closed, pinned: closed.pinned, position: closed.position });
  }

  /** Gọi khi webContents của tab đã bị hủy, dù do người dùng hay do trang tự đóng. */
  remove(tab: Tab): void {
    const index = this.tabs.indexOf(tab);
    if (index < 0) return;
    this.tabs.splice(index, 1);
    const snapshot = this.closingSnapshots.get(tab);
    if (!this.host.closingWithSession && snapshot?.entries.some((e) => internalPage(e.url) !== 'newtab')) this.host.profile.data.pushClosedTab(snapshot);
    this.dropEmptyGroups();
    this.events.onDetach(tab);
    if (this.active === tab) {
      this.active = null;
      const shown = (t: Tab | undefined): Tab | undefined => (t && !this.groupOf(t)?.collapsed ? t : undefined);
      const next = shown(this.tabs[index]) ?? shown(this.tabs[index - 1]) ?? this.tabs.find(shown) ?? this.tabs[index] ?? this.tabs[index - 1];
      if (next) return this.activate(next);
    }
    if (this.tabs.length === 0) this.events.onEmpty();
    else this.events.onChange();
  }

  // ---- Tab ngủ ------------------------------------------------------------

  /** Bỏ trang khỏi bộ nhớ nhưng giữ nguyên chỗ của tab; mở lại tab thì trang được tải lại. */
  sleep(tab: Tab): void {
    const index = this.tabs.indexOf(tab);
    if (index < 0 || tab === this.active || tab.asleep || tab.destroyed) return;
    const { entries, index: at, title } = tab.snapshot(index);
    const copy = new Tab(this.host, undefined, tab.id);
    Object.assign(copy, { pinned: tab.pinned, group: tab.group, seenAt: tab.seenAt });
    copy.contents.setAudioMuted(tab.contents.isAudioMuted());
    copy.restoreAsleep(entries, at, title, tab.icon);
    this.tabs[index] = copy;
    this.events.onAttach(copy);
    this.events.onDetach(tab);
    tab.destroy();
    this.events.onChange();
  }

  // ---- Nhóm ---------------------------------------------------------------

  get groups(): readonly TabGroup[] {
    return this.groupList;
  }

  groupOf(tab: Tab): TabGroup | undefined {
    return tab.group ? this.groupList.find((g) => g.id === tab.group) : undefined;
  }

  /** Tạo nhóm mới từ một tab, hoặc đưa tab vào nhóm đã có. */
  addToGroup(tab: Tab, id?: string): string | null {
    if (tab.pinned) this.setPinned(tab, false);
    if (id === undefined) {
      const color = GROUP_COLORS.find((c) => !this.groupList.some((g) => g.color === c)) ?? 'blue';
      id = randomUUID();
      this.groupList = [...this.groupList, { id, name: '', color, collapsed: false }];
      // Tab đang ở giữa một nhóm khác thì ra khỏi nhóm đó trước, để nhóm cũ không bị tách đôi.
      if (tab.group) this.placeAt(tab, this.groupEnd(tab.group));
    } else if (!this.groupList.some((g) => g.id === id) || tab.group === id) return null;
    else this.placeAt(tab, this.groupEnd(id));
    tab.group = id;
    this.dropEmptyGroups();
    this.events.onChange();
    return id;
  }

  removeFromGroup(tab: Tab): void {
    if (!tab.group) return;
    this.placeAt(tab, this.groupEnd(tab.group));
    tab.group = null;
    this.dropEmptyGroups();
    this.events.onChange();
  }

  updateGroup(id: string, changes: Partial<Pick<TabGroup, 'name' | 'color'>>): void {
    this.change(id, changes);
    this.events.onChange();
  }

  /** Thu gọn nhóm chứa tab đang mở thì chuyển sang tab gần nhất còn thấy được. */
  toggleGroup(id: string): void {
    const group = this.groupList.find((g) => g.id === id);
    if (!group) return;
    this.change(id, { collapsed: !group.collapsed });
    if (!group.collapsed && this.active?.group === id) {
      const at = this.tabs.indexOf(this.active);
      const shown = this.tabs.filter((t) => !this.groupOf(t)?.collapsed);
      const next = shown.find((t) => this.tabs.indexOf(t) > at) ?? shown.at(-1);
      if (next) return this.activate(next);
      this.create();
    } else this.events.onChange();
  }

  ungroup(id: string): void {
    for (const tab of this.tabs) if (tab.group === id) tab.group = null;
    this.dropEmptyGroups();
    this.events.onChange();
  }

  closeGroup(id: string): void {
    const members = this.tabs.filter((t) => t.group === id);
    if (members.length === this.tabs.length) this.create();
    for (const tab of members) this.close(tab);
  }

  /** Dựng lại các nhóm của phiên cũ; `createTabs` tạo các tab nằm trong chúng. */
  restoreGroups<T>(groups: readonly TabGroup[], createTabs: () => T): T {
    this.groupList = [...groups];
    this.restoring = true;
    const result = createTabs();
    this.restoring = false;
    this.dropEmptyGroups();
    return result;
  }

  private change(id: string, changes: Partial<TabGroup>): void {
    this.groupList = this.groupList.map((g) => (g.id === id ? { ...g, ...changes } : g));
  }

  private groupEnd(id: string): number {
    const last = this.tabs.findLastIndex((t) => t.group === id);
    return last < 0 ? this.tabs.length : last + 1;
  }

  /** `index` tính trên danh sách còn chứa tab này. */
  private placeAt(tab: Tab, index: number): void {
    const from = this.tabs.indexOf(tab);
    this.tabs.splice(from, 1);
    this.tabs.splice(from < index ? index - 1 : index, 0, tab);
  }

  /** Tab vừa đổi chỗ: rơi vào giữa một nhóm thì thuộc nhóm đó, rời xa nhóm của mình thì ra khỏi nhóm. */
  private settle(tab: Tab): void {
    if (tab.pinned) tab.group = null;
    else {
      const at = this.tabs.indexOf(tab);
      const left = this.tabs[at - 1]?.group ?? null;
      const right = this.tabs[at + 1]?.group ?? null;
      const alone = !this.tabs.some((t) => t !== tab && t.group === tab.group);
      if (left && left === right) tab.group = left;
      else if (tab.group && !alone && tab.group !== left && tab.group !== right) tab.group = null;
    }
    this.dropEmptyGroups();
  }

  private dropEmptyGroups(): void {
    if (this.restoring) return;
    if (this.groupList.some((g) => !this.tabs.some((t) => t.group === g.id))) this.groupList = this.groupList.filter((g) => this.tabs.some((t) => t.group === g.id));
  }

  saved(): Pick<SavedWindow, 'tabs' | 'activeIndex' | 'groups'> {
    const tabs = this.tabs.filter((t) => !t.destroyed);
    return {
      tabs: tabs.map((t) => {
        const { entries, index, title, pinned } = t.snapshot(0);
        return { entries, index, title, pinned, ...(t.group ? { group: t.group } : {}) };
      }),
      groups: [...this.groupList],
      activeIndex: this.active ? tabs.indexOf(this.active) : 0
    };
  }

  private pinnedCount(): number {
    return this.tabs.filter((t) => t.pinned).length;
  }

  /** Tab ghim luôn đứng trước tab thường. `this.tabs` lúc này chưa chứa tab cần đặt. */
  private clampPosition(pinned: boolean, position: number): number {
    const boundary = this.pinnedCount();
    const [min, max] = pinned ? [0, boundary] : [boundary, this.tabs.length];
    return Math.min(Math.max(position, min), max);
  }
}
