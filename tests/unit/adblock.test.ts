import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AdLists } from '../../electron/main/adblock/ad-lists';
import { extensionFiles, ALLOW_FROM } from '../../electron/main/adblock/extension-files';
import { parseFilters } from '../../electron/main/adblock/filters';
import { AdMatcher, patternOf } from '../../electron/main/adblock/matcher';
import { parsePreference } from '../../shared/settings';
import { makeFilters } from '../fixtures/adblock';

const web = vi.hoisted(() => ({ files: {} as Record<string, Buffer> }));
vi.mock('electron', () => ({ session: { fromPartition: () => ({ fetch: async (url: string) => new Response(web.files[url.split('/').at(-1)!] as never) }) } }));
const matcher = (...lines: string[]): AdMatcher => {
  const f = parseFilters(makeFilters([...lines, '||khac.test^']));
  return new AdMatcher(f.block, f.allow);
};
const ask = (m: AdMatcher, url: string, initiator = 'bao.vn', type: 'script' | 'image' | 'main_frame' | 'sub_frame' = 'script') => m.blocks({ url, type, initiator });

describe('đọc quy tắc và so khớp', () => {
  it('chặn cả tên miền con, không chặn khi chính người dùng mở trang đó', () => {
    const m = matcher('||qc.vn^', '||a.qc.vn^');
    expect([ask(m, 'https://x.qc.vn/a.js'), ask(m, 'https://khongqc.vn/a.js'), ask(m, 'https://qc.vn/', '', 'main_frame')]).toEqual([true, false, false]);
  });
  it('bên thứ ba, loại và trang gửi yêu cầu', () => {
    const m = matcher('||mang.vn^$third-party', '/bieu-ngu/*$image,domain=bao.vn|~con.bao.vn');
    expect([ask(m, 'https://a.mang.vn/1.js'), ask(m, 'https://a.mang.vn/1.js', 'www.mang.vn')]).toEqual([true, false]);
    const url = 'https://bao.vn/bieu-ngu/1.png';
    expect([ask(m, url, 'bao.vn', 'image'), ask(m, url, 'bao.vn'), ask(m, url, 'con.bao.vn', 'image'), ask(m, url, 'khac.vn', 'image')]).toEqual([true, false, false, false]);
  });
  it('ngoại lệ thắng quy tắc chặn', () => {
    const m = matcher('||qc.vn^', '@@||qc.vn/can.js$domain=bao.vn', '@@||mien.vn^$document');
    expect([ask(m, 'https://qc.vn/can.js'), ask(m, 'https://qc.vn/can.js', 'khac.vn'), ask(m, 'https://qc.vn/b.js', 'mien.vn')]).toEqual([false, true, false]);
  });
  it('mẫu địa chỉ: mốc đầu, mốc cuối, dấu ngăn, chữ hoa', () => {
    expect(patternOf('||qc.vn^ads').test('https://a.qc.vn/ads')).toBe(true);
    expect(patternOf('|https://qc.').test('http://x/?u=https://qc.vn')).toBe(false);
    expect(patternOf('.swf|').test('http://x/a.swf?1')).toBe(false);
    expect(patternOf('/Ads/', true).test('http://x/ads/')).toBe(false);
    expect(ask(matcher('-banner-ads-'), 'https://x.vn/a-BANNER-ads-1.js')).toBe(true);
  });
  it('bỏ qua thứ không hiểu và không nhận bộ chọn chèn được mã', () => {
    const f = parseFilters(makeFilters(['||a.vn^', '||b.vn^$csp=x', '/re[0-9]/', 'c.vn##div{color:red}', 'c.vn##+js(x)', 'c.vn#?#div:-abp-has(a)', 'c.vn,~m.c.vn##.ad', '##.chung', 'd.vn#@#.chung', '@@||e.vn^$generichide', '||p.vn^$popup']));
    expect(f.block).toEqual([{ requestDomains: ['a.vn'] }]);
    expect([f.specific, f.unhide, f.generic, f.noGeneric]).toEqual([{ 'c.vn': ['.ad'] }, { 'm.c.vn': ['.ad'], 'd.vn': ['.chung'] }, ['.chung'], ['e.vn']]);
    expect(f.popup).toEqual([{ requestDomains: ['p.vn'] }]);
  });
  it('từ chối file hỏng', () => {
    const good = makeFilters(['||a.vn^']);
    for (const bad of [Buffer.from('<html>'), good.subarray(0, -9), makeFilters([]), makeFilters(['||a.vn^'], 'hôm nay')]) expect(() => parseFilters(bad)).toThrow();
  });
});

it('danh sách website được miễn được kiểm tra trước khi lưu', () => {
  expect(parsePreference('ads.allowed', 'https://www.bao.vn/x\nkhông phải\nbao.vn')).toBe('bao.vn');
});

describe('bộ lọc kèm trong ứng dụng', () => {
  const filters = parseFilters(readFileSync('resources/adblock.json.gz'));
  const m = new AdMatcher(filters.block, filters.allow);
  it('chặn các mạng quảng cáo quen mặt, cả của Việt Nam', () => {
    for (const url of ['https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', 'https://media1.admicro.vn/core/admcore.js',
      'https://scdn.eclick.vn/delivery/eclick.js', 'https://ib.adnxs.com/ut/v3', 'https://static.adtima.vn/a.js']) expect(ask(m, url), url).toBe(true);
  });
  it('không chặn phần cần thiết của trang tốt', () => {
    for (const [url, from] of [['https://s1.vnecdn.net/vnexpress/restruct/j/v1/main.js', 'vnexpress.net'], ['https://www.youtube.com/s/player/base.js', 'youtube.com'],
      ['https://ajax.googleapis.com/ajax/libs/jquery/3.7.1/jquery.min.js', 'tuoitre.vn'], ['https://www.gstatic.com/recaptcha/releases/x/recaptcha__vi.js', 'bao.vn'], ['https://connect.facebook.net/vi_VN/sdk.js', 'bao.vn'],
      ['https://accounts.google.com/gsi/client', 'bao.vn'], ['https://widget.subiz.com/sbz/app.js', 'bao.vn'], ['https://sp.zalo.me/plugins/sdk.js', 'bao.vn']] as const) expect(ask(m, url, from), url).toBe(false);
  });
  it('vừa giới hạn của Chromium và số quy tắc không trùng nhau', () => {
    const rules = JSON.parse(extensionFiles(filters)['ads.json']!) as { id: number; condition: { urlFilter?: string } }[];
    expect(rules.length).toBeLessThan(30_000);
    expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
    expect(filters.block.length).toBeLessThan(ALLOW_FROM);
    expect(rules.some((r) => r.condition.urlFilter === '' || r.condition.urlFilter?.startsWith('||*'))).toBe(false);
  });
});

describe('bộ lọc dùng chung cho các hồ sơ', () => {
  it('chọn bộ lọc mới nhất, tạo thư mục một lần, tải bản mới và bỏ qua file hỏng', async () => {
    const work = mkdtempSync(join(tmpdir(), 'webcrm-loc-'));
    const options = { bundled: join(work, 'kem.gz'), downloaded: join(work, 'tai.gz'), directory: join(work, 'tien-ich'), repository: 'a/b' };
    writeFileSync(options.bundled, makeFilters(['||cu.vn^'], '2027-01-01T00:00'));
    writeFileSync(options.downloaded, 'hỏng');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lists = new AdLists(options);
    expect(lists.filters?.version).toBe('2027-01-01T00:00');
    const folder = lists.folder();
    expect(readdirSync(folder).sort()).toEqual(['ads.json', 'hide.css', 'hide.js', 'manifest.json', 'passkeys.js', 'signals.json', 'youtube.js']);

    web.files = { 'adblock-version.txt': Buffer.from('2027-01-02T00:00\n'), 'adblock.json.gz': Buffer.from('hỏng') };
    expect(await lists.update()).toBe(false);
    web.files['adblock.json.gz'] = makeFilters(['||moi.vn^'], '2027-01-02T00:00');
    expect([await lists.update(), await lists.update()]).toEqual([true, false]);
    const next = new AdLists(options);
    expect(next.filters?.block).toEqual([{ requestDomains: ['moi.vn'] }]);
    next.folder();
    expect(readdirSync(options.directory)).toHaveLength(1);
    expect(existsSync(folder)).toBe(false);
    rmSync(work, { recursive: true });
  });
});
