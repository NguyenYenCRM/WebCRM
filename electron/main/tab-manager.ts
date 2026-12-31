import type { NavigationEntry, WebContents } from 'electron';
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
  adopted?: WebContents;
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
    this.tabs.splice(this.clampPosition(tab.pinned, options.position ?? this.tabs.length), 0, tab);
    this.events.onAttach(tab);
    if (options.history && options.asleepTitle !== undefined) {
      tab.restoreAsleep(options.history.entries, options.history.index, options.asleepTitle);
    } else if (options.history) tab.restore(options.history.entries, options.history.index);
    else if (options.target) tab.load(options.target);
    else if (!options.adopted) tab.loadNewTab();
    if (options.activate !== false) this.activate(tab);
    else this.events.onChange();
    return tab;
  }

  activate(tab: Tab): void {
    this.active = tab;
    tab.wake();
    this.events.onActivated(tab);
    this.events.onChange();
  }

  activateOffset(offset: number): void {
    if (!this.active || this.tabs.length < 2) return;
    const index = this.tabs.indexOf(this.active) + offset;
    this.activate(this.tabs[(index + this.tabs.length) % this.tabs.length]!);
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
    this.events.onChange();
  }

  setPinned(tab: Tab, pinned: boolean): void {
    if (tab.pinned === pinned) return;
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    tab.pinned = pinned;
    this.tabs.splice(this.pinnedCount(), 0, tab);
    this.events.onChange();
  }

  duplicate(tab: Tab): Tab {
    const { entries, index } = tab.snapshot(0);
    return this.create({ history: { entries, index }, pinned: tab.pinned, position: this.tabs.indexOf(tab) + 1 });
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

  restoreClosed(): void {
    const closed = this.host.profile.data.popClosedTab();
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
    this.events.onDetach(tab);
    if (this.active === tab) {
      this.active = null;
      const next = this.tabs[index] ?? this.tabs[index - 1];
      if (next) return this.activate(next);
    }
    if (this.tabs.length === 0) this.events.onEmpty();
    else this.events.onChange();
  }

  saved(): Pick<SavedWindow, 'tabs' | 'activeIndex'> {
    const tabs = this.tabs.filter((t) => !t.destroyed);
    return {
      tabs: tabs.map((t) => {
        const { entries, index, title, pinned } = t.snapshot(0);
        return { entries, index, title, pinned };
      }),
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
