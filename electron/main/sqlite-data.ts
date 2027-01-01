import type { WebContents } from 'electron';
import type { SearchEngine as StoredEngine, ProfileStore } from '../database';
import type { EngineInput } from '../../shared/ipc';
import type { SearchEngineList } from '../../shared/types';
import { GROUP_COLORS } from '../../shared/tools';
import type { ClosedTab, PageMatch, ProfileDataPort, SavedWindow } from './data-port';
import { recordHistory } from './history-recorder';

const toEngine = (e: StoredEngine): SearchEngineList['engines'][number] => ({
  id: String(e.id), name: e.name, searchUrl: e.searchUrl, suggestUrl: e.suggestUrl, builtin: e.isBuiltin
});

/** Nối ProfileDataPort với kho SQLite của một hồ sơ. */
export class SqliteProfileData implements ProfileDataPort {
  private started = false;

  constructor(private store: ProfileStore) {}

  trackHistory(contents: WebContents): void {
    recordHistory(contents, this.store);
  }

  searchHistory(text: string, limit: number): PageMatch[] {
    return this.guard([], () => this.store.history.suggest(text, limit).map(({ url, title }) => ({ url, title })));
  }

  searchBookmarks(text: string, limit: number): PageMatch[] {
    return this.guard([], () => this.store.bookmarks.search(text, { limit }).map(({ url, title }) => ({ url, title })));
  }

  listEngines(): SearchEngineList {
    const stored = this.store.searchEngines.list();
    return { engines: stored.map(toEngine), defaultId: String(stored.find((e) => e.isDefault)?.id ?? '') };
  }

  setDefaultEngine(id: string): void {
    this.store.searchEngines.setDefault(Number(id));
  }

  saveEngine({ id, name, searchUrl }: EngineInput): void {
    const engines = this.store.searchEngines;
    if (id === undefined) {
      engines.add({ name, searchUrl });
      return;
    }
    // URL gợi ý cũ không còn đúng khi công cụ được trỏ sang website khác.
    const changed = engines.get(Number(id)).searchUrl !== searchUrl;
    engines.update(Number(id), { name, searchUrl, ...(changed ? { suggestUrl: null } : {}) });
  }

  removeEngine(id: string): void {
    this.store.searchEngines.delete(Number(id));
  }

  pushClosedTab({ entries, index, pinned, position }: ClosedTab): void {
    const current = entries[index];
    if (!current) return;
    this.guard(null, () =>
      this.store.sessions.pushClosedTab({ ...current, entries, activeEntry: index, pinned }, { index: position })
    );
  }

  popClosedTab(id?: number): ClosedTab | null {
    const closed = this.guard(null, () => this.store.sessions.popClosedTab(id));
    if (!closed) return null;
    const { tab, tabIndex } = closed;
    return { entries: tab.entries, index: tab.activeEntry, title: tab.title, pinned: tab.pinned, position: tabIndex };
  }

  closedTabCount(): number {
    return this.guard(0, () => this.store.sessions.closedTabs().length);
  }

  loadSession(always = false): SavedWindow[] {
    const previous = this.guard(null, () => this.store.sessions.begin());
    this.started = true;
    if (!previous || !(always || this.store.settings.get('session.restoreOnStartup'))) return [];
    return previous.windows.map((w) => ({
      bounds: w.bounds,
      maximized: w.maximized,
      activeIndex: w.activeTab,
      tabs: w.tabs.map((t) => ({ entries: t.entries, index: t.activeEntry, title: t.title, pinned: t.pinned, ...(t.group ? { group: t.group } : {}) })),
      groups: (w.groups ?? []).map((g) => ({ ...g, color: GROUP_COLORS.find((c) => c === g.color) ?? 'blue' }))
    }));
  }

  saveSession(windows: SavedWindow[], cleanExit: boolean): void {
    if (!this.started) return;
    this.guard(undefined, () =>
      this.store.sessions.save(
        windows.map((w) => ({
          bounds: w.bounds,
          maximized: w.maximized,
          activeTab: w.activeIndex,
          ...(w.groups ? { groups: w.groups } : {}),
          tabs: w.tabs.map((t) => ({
            ...(t.group ? { group: t.group } : {}),
            url: t.entries[t.index]?.url ?? '', title: t.title, pinned: t.pinned, entries: t.entries, activeEntry: t.index }))
        })),
        { cleanExit }
      )
    );
  }

  /** Lỗi dữ liệu không được làm hỏng việc duyệt web. */
  private guard<T>(fallback: T, work: () => T): T {
    try {
      return work();
    } catch (error) {
      console.error('[webcrm] Lỗi dữ liệu:', error);
      return fallback;
    }
  }
}
