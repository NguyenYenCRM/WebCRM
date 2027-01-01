import { GROUP_COLORS, GROUP_NAME_MAX, TOOLS_CHANNELS as C, type RequestAnswer } from '../../../shared/tools';
import { confirm, importSummary } from '../library-actions';
import { popupGroupMenu } from '../menu';
import { accelerationWanted, setAcceleration } from '../tools/acceleration';
import { listPeople, savePeople } from '../tools/autofill';
import { isDefaultBrowser, makeDefaultBrowser } from '../tools/default-browser';
import { findBrowsers, importFromBrowser } from '../tools/import-browsers';
import type { Handle } from './library';
import { asBoolean, asInteger, asOneOf, asRecord, asString } from './validate';

const ID = 64;
const PROFILE = 'profile:';

function asAnswer(value: unknown): RequestAnswer {
  if (value === null) return null;
  const r = asRecord(value);
  if ('source' in r) return { source: asString(r['source'], 200), audio: asBoolean(r['audio']) };
  return { username: asString(r['username'], 1000), password: asString(r['password'], 1000) };
}

export function registerToolsIpc(handle: Handle): void {
  handle(C.groupUpdate, (c, id, name, color) => c.tabs.updateGroup(asString(id, ID), { name: asString(name, GROUP_NAME_MAX).trim(), color: asOneOf(color, GROUP_COLORS) }));
  handle(C.groupToggle, (c, id) => c.tabs.toggleGroup(asString(id, ID)));
  handle(C.groupMenu, (c, id) => popupGroupMenu(c, asString(id, ID)));

  handle(C.closedTabs, (c) => c.profile.store.sessions.closedTabs().slice(0, 20).map(({ id, tab }) => ({ id, title: tab.title, url: tab.url })));
  handle(C.reopenTab, (c, id) => {
    c.tabs.restoreClosed(asInteger(id, 1, Number.MAX_SAFE_INTEGER));
    c.sharedChanged();
  });

  handle(C.reader, (c) => c.tabs.activeTab?.reader?.article ?? null);
  handle(C.readerImage, (c, block) => c.readerImage(asInteger(block, 0, 100_000)));
  handle(C.answer, (c, id, answer) => c.answerRequest(asString(id, ID), asAnswer(answer)));

  handle(C.people, (c) => listPeople(c.profile.store));
  handle(C.savePeople, (c, people) => savePeople(c.profile.store, people));

  handle(C.importSources, (c) => [
    ...c.profiles.unowned(c.profile.id).map(({ id, name, count }) => ({ id: PROFILE + id, label: `Hồ sơ "${name}" trên máy này (${count} trang)` })),
    ...findBrowsers().map(({ id, label, emails }) => ({ id, label, email: emails[0] }))
  ]);
  handle(C.importFrom, (c, id) => {
    const source = asString(id, 200);
    const from = c.profiles.unowned(c.profile.id).find((p) => PROFILE + p.id === source);
    const result = from ? c.profile.store.importBookmarks(c.profiles.get(from.id).store.exportBookmarks()) : importFromBrowser(c.profile.store, source);
    c.libraryChanged('bookmarks');
    return importSummary(result);
  });

  handle(C.isDefault, () => isDefaultBrowser());
  handle(C.makeDefault, () => makeDefaultBrowser());
  handle(C.acceleration, () => accelerationWanted());
  handle(C.setAcceleration, (_c, on) => setAcceleration(asBoolean(on)));
  handle(C.reset, async (c) => {
    const detail = 'Mọi lựa chọn trong Cài đặt của hồ sơ này trở về như lúc mới cài. Dấu trang, lịch sử, mật khẩu, tiện ích và thông tin điền sẵn vẫn còn.';
    if (!(await confirm(c.window, 'Đặt lại cài đặt?', detail, 'Đặt lại'))) return false;
    c.resetPreferences();
    return true;
  });
}
