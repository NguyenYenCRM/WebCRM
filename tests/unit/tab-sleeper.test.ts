import { afterEach, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ systemPreferences: {} }));
const { startTabSleeper } = await import('../../electron/main/tools/tab-sleeper');

afterEach(() => vi.useRealTimers());

const tab = (name: string, extra: object = {}, contents: object = {}) => ({
  name, destroyed: false, asleep: false, pinned: false, page: null, showsError: false, keepAwake: false, seenAt: Date.now(), currentUrl: 'https://a.vn/',
  contents: { isCurrentlyAudible: () => false, isLoading: () => false, isDevToolsOpened: () => false, executeJavaScriptInIsolatedWorld: async () => false, ...contents }, ...extra
});

it('chỉ cho ngủ những tab lâu không xem và không bận', async () => {
  vi.useFakeTimers();
  const all = [
    tab('thường'), tab('đang xem'), tab('ghim', { pinned: true }), tab('gõ dở', { keepAwake: true }), tab('họp', { currentUrl: 'https://hop.vn/' }),
    tab('có tiếng', {}, { isCurrentlyAudible: () => true }), tab('video tắt tiếng', {}, { executeJavaScriptInIsolatedWorld: async () => true }), tab('cài đặt', { page: 'settings' })
  ];
  const slept: string[] = [];
  let minutes = '15';
  startTabSleeper(() => [{
    isShown: (t: { name: string }) => t.name === 'đang xem',
    profile: {
      prefs: { get: (key: string) => (key === 'tools.sleepTabs' ? minutes : 'ask') },
      store: { permissions: { get: (origin: string) => (origin === 'https://hop.vn' ? 'allow' : 'ask') } }
    },
    tabs: { all, sleep: (t: { name: string; asleep: boolean }) => { t.asleep = true; slept.push(t.name); } }
  }] as never);
  await vi.advanceTimersByTimeAsync(14 * 60_000);
  expect(slept).toEqual([]);
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  expect(slept).toEqual(['thường']);
  minutes = '0';
  all[0]!.asleep = false;
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  expect(slept).toEqual(['thường']);
});
