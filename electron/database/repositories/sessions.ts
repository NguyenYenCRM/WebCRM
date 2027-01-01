import type { ProfileContext } from '../profile-context';
import { DataError } from '../errors';
import * as check from '../validate';

export interface NavEntry {
  url: string;
  title: string;
}

/** Trạng thái một tab. Cố ý không có pageState, vì nó chứa nội dung biểu mẫu đã nhập. */
export interface TabState {
  url: string;
  title: string;
  faviconUrl: string | null;
  pinned: boolean;
  muted: boolean;
  /** Mã nhóm trong `groups` của cửa sổ. */
  group?: string;
  /** Lịch sử Back/Forward, dùng cho webContents.navigationHistory.restore(). */
  entries: NavEntry[];
  activeEntry: number;
}

export interface SavedGroup {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
}

export type TabInput = Pick<TabState, 'url'> & Partial<TabState>;

export interface WindowState {
  bounds: { x: number; y: number; width: number; height: number } | null;
  maximized: boolean;
  activeTab: number;
  tabs: TabState[];
  /** Không có ở phiên do bản cũ lưu. */
  groups?: SavedGroup[];
}

export interface WindowInput {
  bounds?: WindowState['bounds'];
  maximized?: boolean;
  activeTab?: number;
  tabs: TabInput[];
  groups?: readonly SavedGroup[];
}

export interface SavedSession {
  startedAt: number;
  savedAt: number;
  /** false: lần trước ứng dụng tắt đột ngột. */
  cleanExit: boolean;
  tabCount: number;
  windows: WindowState[];
}

export interface ClosedTab {
  id: number;
  windowId: string | null;
  tabIndex: number;
  closedAt: number;
  tab: TabState;
}

const MAX_ENTRIES = 50;
const MAX_CLOSED_TABS = 50;
/** Ngoài trang web, giữ được trang nội bộ như about:blank hoặc webcrm://newtab. */
const TAB_PROTOCOLS = ['http:', 'https:', 'file:', 'about:', 'webcrm:'];

export function normalizeTab(input: TabInput): TabState {
  const own: NavEntry = { url: check.url(input.url, 'Địa chỉ tab', TAB_PROTOCOLS), title: check.looseText(input.title) };
  let entries: NavEntry[] = [];
  let active = 0;
  (Array.isArray(input.entries) ? input.entries : []).forEach((entry, i) => {
    try {
      const url = check.url(entry.url, 'Địa chỉ', TAB_PROTOCOLS);
      if (i <= (input.activeEntry ?? 0)) active = entries.length;
      entries.push({ url, title: check.looseText(entry.title) });
    } catch {
      // Bỏ mục không khôi phục được (data:, blob:...), giữ các mục còn lại.
    }
  });
  if (entries.length === 0) {
    entries = [own];
    active = 0;
  } else if (entries.length > MAX_ENTRIES) {
    const start = Math.min(Math.max(0, active - MAX_ENTRIES + 10), entries.length - MAX_ENTRIES);
    entries = entries.slice(start, start + MAX_ENTRIES);
    active -= start;
  }
  return {
    ...own,
    faviconUrl: check.favicon(input.faviconUrl),
    pinned: input.pinned === true,
    muted: input.muted === true,
    ...(typeof input.group === 'string' ? { group: input.group } : {}),
    entries,
    activeEntry: active,
  };
}

function normalizeWindow(input: WindowInput): WindowState {
  if (!input || !Array.isArray(input.tabs)) {
    throw new DataError('VALIDATION', 'Cửa sổ trong phiên phải có danh sách tab.');
  }
  const tabs: TabState[] = [];
  let activeTab = 0;
  input.tabs.forEach((tab, i) => {
    try {
      const state = normalizeTab(tab);
      if (i <= (input.activeTab ?? 0)) activeTab = tabs.length;
      tabs.push(state);
    } catch {
      // Một tab lỗi không được làm mất cả phiên.
    }
  });
  const b = input.bounds;
  const validBounds = b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width > 0 && b.height > 0;
  return {
    bounds: validBounds ? { x: b.x, y: b.y, width: b.width, height: b.height } : null,
    maximized: input.maximized === true,
    activeTab,
    tabs,
    ...(input.groups?.length ? { groups: input.groups.map(({ id, name, color, collapsed }) => ({ id, name, color, collapsed })) } : {}),
  };
}

interface SessionRow {
  started_at: number;
  saved_at: number;
  clean_exit: number;
  tab_count: number;
  windows: string;
}

export class SessionsRepository {
  readonly #ctx: ProfileContext;

  constructor(ctx: ProfileContext) {
    this.#ctx = ctx;
  }

  /**
   * Gọi một lần khi hồ sơ được mở, trước save(). Trả về phiên lần trước để khôi phục.
   * Phiên trống không đè lên phiên cũ, nên tắt ngang ngay lúc mở cũng không mất tab.
   */
  begin(): SavedSession | null {
    const params = { profile: this.#ctx.profileId };
    return this.#ctx.db.transaction(() => {
      if ((this.#read('current')?.tabCount ?? 0) > 0) {
        this.#ctx.db.run(`DELETE FROM session_metadata WHERE profile_id = $profile AND slot = 'previous'`, params);
        this.#ctx.db.run(
          `UPDATE session_metadata SET slot = 'previous' WHERE profile_id = $profile AND slot = 'current'`,
          params,
        );
      }
      this.#write([], false, this.#ctx.now());
      return this.previous();
    });
  }

  /** Phiên lần trước, cho nút "Khôi phục phiên trước". */
  previous(): SavedSession | null {
    const session = this.#read('previous');
    return session && session.tabCount > 0 ? session : null;
  }

  /** Ghi đè trạng thái phiên hiện tại. Tab không hợp lệ bị bỏ qua. */
  save(windows: readonly WindowInput[], options: { cleanExit?: boolean } = {}): void {
    const states = windows.map(normalizeWindow).filter((window) => window.tabs.length > 0);
    this.#ctx.db.transaction(() => {
      this.#write(states, options.cleanExit === true, this.#read('current')?.startedAt ?? this.#ctx.now());
    });
  }

  /** Quên mọi phiên đã lưu, dùng khi người dùng xóa dữ liệu duyệt web. */
  clear(): void {
    this.#ctx.db.transaction(() => {
      const params = { profile: this.#ctx.profileId };
      this.#ctx.db.run('DELETE FROM session_metadata WHERE profile_id = $profile', params);
      this.#ctx.db.run('DELETE FROM closed_tabs WHERE profile_id = $profile', params);
    });
    this.#ctx.db.flushDeleted();
  }

  /** Trả về null nếu tab không đáng nhớ (trang trống, trang nội bộ, địa chỉ không khôi phục được). */
  pushClosedTab(tab: TabInput, place: { windowId?: string | number | null; index?: number } = {}): number | null {
    let state: TabState;
    try {
      state = normalizeTab(tab);
    } catch {
      return null;
    }
    if (/^(about|webcrm):/.test(state.url) && state.entries.length <= 1) return null;
    return this.#ctx.db.transaction(() => {
      const { id } = this.#ctx.db.run(
        `INSERT INTO closed_tabs (profile_id, window_id, tab_index, tab, closed_at)
         VALUES ($profile, $window, $index, $tab, $now)`,
        {
          profile: this.#ctx.profileId,
          window: place.windowId === undefined || place.windowId === null ? null : String(place.windowId),
          index: place.index === undefined ? 0 : check.integer(place.index, 'Vị trí tab'),
          tab: JSON.stringify(state),
          now: this.#ctx.now(),
        },
      );
      this.#ctx.db.run(
        `DELETE FROM closed_tabs WHERE profile_id = $profile AND id NOT IN
           (SELECT id FROM closed_tabs WHERE profile_id = $profile ORDER BY id DESC LIMIT $max)`,
        { profile: this.#ctx.profileId, max: MAX_CLOSED_TABS },
      );
      return id;
    });
  }

  closedTabs(): ClosedTab[] {
    return this.#ctx.db
      .all<{ id: number; window_id: string | null; tab_index: number; tab: string; closed_at: number }>(
        'SELECT * FROM closed_tabs WHERE profile_id = $profile ORDER BY id DESC',
        { profile: this.#ctx.profileId },
      )
      .map((row) => ({
        id: row.id,
        windowId: row.window_id,
        tabIndex: row.tab_index,
        closedAt: row.closed_at,
        tab: JSON.parse(row.tab) as TabState,
      }));
  }

  /** Lấy ra tab vừa đóng (Ctrl+Shift+T), hoặc một tab cụ thể trong danh sách. */
  popClosedTab(id?: number): ClosedTab | null {
    return this.#ctx.db.transaction(() => {
      const tabs = this.closedTabs();
      const found = id === undefined ? tabs[0] : tabs.find((tab) => tab.id === id);
      if (!found) return null;
      this.#ctx.db.run('DELETE FROM closed_tabs WHERE profile_id = $profile AND id = $id', {
        profile: this.#ctx.profileId,
        id: found.id,
      });
      return found;
    });
  }

  #read(slot: 'current' | 'previous'): SavedSession | null {
    const row = this.#ctx.db.get<SessionRow>(
      'SELECT * FROM session_metadata WHERE profile_id = $profile AND slot = $slot',
      { profile: this.#ctx.profileId, slot },
    );
    if (!row) return null;
    return {
      startedAt: row.started_at,
      savedAt: row.saved_at,
      cleanExit: row.clean_exit === 1,
      tabCount: row.tab_count,
      windows: JSON.parse(row.windows) as WindowState[],
    };
  }

  #write(windows: WindowState[], cleanExit: boolean, startedAt: number): void {
    this.#ctx.db.run(
      `INSERT INTO session_metadata (profile_id, slot, started_at, saved_at, clean_exit, tab_count, windows)
       VALUES ($profile, 'current', $started, $now, $clean, $count, $windows)
       ON CONFLICT DO UPDATE SET started_at = excluded.started_at, saved_at = excluded.saved_at,
         clean_exit = excluded.clean_exit, tab_count = excluded.tab_count, windows = excluded.windows`,
      {
        profile: this.#ctx.profileId,
        started: startedAt,
        now: this.#ctx.now(),
        clean: cleanExit ? 1 : 0,
        count: windows.reduce((total, window) => total + window.tabs.length, 0),
        windows: JSON.stringify(windows),
      },
    );
  }
}
