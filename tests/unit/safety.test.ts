import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ProfileContext } from '../../electron/main/data-port';
import { Blocklist } from '../../electron/main/safety/blocklist';
import { SafetyGuard } from '../../electron/main/safety/safety-guard';
import { DEFAULT_PREFERENCES, parsePreference } from '../../shared/settings';
import { readSite, siteOf } from '../../shared/safety';
import { makeBlocklist } from '../fixtures/blocklist';

const web = vi.hoisted(() => ({ files: {} as Record<string, Buffer> }));
vi.mock('electron', () => ({ session: { fromPartition: () => ({ fetch: async (url: string) => new Response(web.files[url.split('/').at(-1)!] as never, { status: web.files[url.split('/').at(-1)!] ? 200 : 404 }) }) } }));

const names = { danger: ['lua-dao.vn', 'a.chung.vn'], adult: Array.from({ length: 50 }, (_, i) => `x${i}.vn`), gambling: ['bet'] };

describe('danh sách chặn', () => {
  const list = Blocklist.parse(makeBlocklist(names));
  it('chặn tên có trong danh sách và trang con, không chặn trang mẹ', () => {
    expect(names.adult.every((n) => list.has(n, 'adult'))).toBe(true);
    expect([list.has('dang-nhap.lua-dao.vn', 'danger'), list.has('chung.vn', 'danger'), list.has('khong-lua-dao.vn', 'danger'), list.has('lua-dao.vn', 'adult')]).toEqual([true, false, false, false]);
    expect([list.has('abc.bet', 'gambling'), list.has('bet.vn', 'gambling')]).toEqual([true, false]);
  });
  it('chặn theo chữ trong tên, trừ các tên được miễn', () => {
    expect([list.has('xemporn88.net', 'adult'), list.has('nhacai1.net', 'gambling'), list.has('ville-pornic.fr', 'adult')]).toEqual([true, true, false]);
  });
  it('từ chối file hỏng hoặc bị cắt', () => {
    const file = makeBlocklist(names);
    for (const bad of [Buffer.alloc(0), Buffer.from('<html>404'), file.subarray(0, -3), Buffer.concat([file, Buffer.alloc(6)])]) expect(() => Blocklist.parse(bad)).toThrow();
  });
});

describe('danh sách kèm trong ứng dụng', () => {
  const list = Blocklist.parse(readFileSync('resources/blocklist.bin'));
  it('chặn các trang quen mặt', () => {
    for (const n of ['pornhub.com', 'vi.xvideos.com', 'xnxx.com']) expect(list.has(n, 'adult'), n).toBe(true);
    for (const n of ['bet365.com', '1xbet.com', 'abc.casino']) expect(list.has(n, 'gambling'), n).toBe(true);
  });
  it('không chặn trang tốt', () => {
    const good = ['google.com', 'facebook.com', 'youtube.com', 'zalo.me', 'vnexpress.net', 'tuoitre.vn', 'www.vietnamplus.vn', 'www.vaticannews.va', 'www.giaophanbaria.org', 'vatican.va',
      'vietcombank.com.vn', 'momo.vn', 'shopee.vn', 'github.com', 'someone.github.io', 'abc.blogspot.com', 'vi.wikipedia.org', 'supabase.co', 'essex.ac.uk', 'bachkhoa.edu.vn', 'chinhphu.vn', 'pornic.fr'];
    for (const n of good) for (const c of ['danger', 'adult', 'gambling'] as const) expect(list.has(n, c), `${n} ${c}`).toBe(false);
  });
});

it('nhận tên trang từ chữ người dùng gõ', () => {
  expect([readSite(' TenTrang.vn '), readSite('https://www.tentrang.vn/a?b'), readSite('abc'), readSite('a b.vn')]).toEqual(['tentrang.vn', 'tentrang.vn', null, null]);
  expect([siteOf('view-source:https://A.vn./x'), siteOf('webcrm://newtab/'), siteOf('file:///a')]).toEqual(['a.vn', '', '']);
  expect(parsePreference('safety.allowed', 'https://b.vn/x\nrác\nA.vn\nb.vn')).toBe('a.vn\nb.vn');
  expect(parsePreference('safety.allowed', 5)).toBeUndefined();
  for (const [value, ok] of [['', true], ['520', true], ['100', false], ['9999', false], ['5e2', false], [520, false]] as const) expect(parsePreference('ai.width', value)).toBe(ok ? value : undefined);
});

it('tải danh sách mới và dùng ngay; file hỏng hoặc cũ hơn thì giữ danh sách đang có', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'webcrm-ds-'));
  const options = { bundled: join(folder, 'kem.bin'), downloaded: join(folder, 'moi.bin'), repository: 'a/b' };
  const profile = { prefs: { get: (key: keyof typeof DEFAULT_PREFERENCES) => DEFAULT_PREFERENCES[key] } } as unknown as ProfileContext;
  const newer = makeBlocklist({ ...names, danger: ['moi-lap.vn'] }, '2099-02-01T00:00');
  const serve = (version: string, file: Buffer): void => { web.files = { 'blocklist-version.txt': Buffer.from(version), 'blocklist.bin': file }; };
  try {
    writeFileSync(options.bundled, makeBlocklist(names, '2099-01-01T00:00'));
    const guard = new SafetyGuard(options);
    expect(await guard.update()).toBe(false);
    serve('2098-01-01T00:00', newer);
    expect(await guard.update()).toBe(false);
    serve('2099-02-01T00:00', newer.subarray(0, -2));
    expect(await guard.update()).toBe(false);
    expect([guard.check('http://lua-dao.vn/', profile), guard.check('http://moi-lap.vn/', profile)]).toEqual(['danger', null]);
    serve('2099-02-01T00:00', newer);
    expect(await guard.update()).toBe(true);
    expect([guard.check('http://lua-dao.vn/', profile), guard.check('http://moi-lap.vn/', profile)]).toEqual([null, 'danger']);
    expect(new SafetyGuard(options).version).toBe('2099-02-01T00:00');
    writeFileSync(options.downloaded, 'hỏng');
    expect(new SafetyGuard(options).version).toBe('2099-01-01T00:00');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
