import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFilters } from '../../electron/main/adblock/filters';
import { webkitPattern, webkitRules } from '../../mobile/ui/ad-rules';
import { adsBlockedOn, Hiding, toggleAdsOn } from '../../mobile/ui/src/ads';
import { EMPTY_VAULT, importLogins, putLogin, readVault } from '../../mobile/ui/src/passwords';

describe('chặn quảng cáo trên điện thoại', () => {
  it('mẫu địa chỉ cho WebKit khớp đúng chỗ', () => {
    const fits = (filter: string, url: string): boolean => new RegExp(webkitPattern(filter), 'i').test(url);
    expect(fits('||qc.vn^', 'https://qc.vn/a.js')).toBe(true);
    expect(fits('||qc.vn^', 'https://x.qc.vn')).toBe(true);
    expect(fits('||qc.vn^', 'https://qc.vn.tot.com/')).toBe(false);
    expect(fits('||qc.vn^', 'https://tot.com/?u=qc.vn')).toBe(false);
    expect(fits('-banner-ads-', 'http://localhost:8123/anh/x-banner-ads-1.js')).toBe(true);
    expect(fits('/a*b|', 'https://c.vn/a1b')).toBe(true);
    expect(fits('/a*b|', 'https://c.vn/a1bc')).toBe(false);
  });
  it('mọi quy tắc đều viết theo cách WebKit hiểu: một quy tắc sai làm hỏng cả bộ lọc', () => {
    const { block, allow } = parseFilters(readFileSync('resources/adblock.json.gz'));
    const rules = [...webkitRules(block, 'block'), ...webkitRules(allow, 'ignore-previous-rules')];
    expect(rules.length).toBeGreaterThan(50_000);
    expect(rules.length).toBeLessThan(150_000);
    // Không có "hoặc", số lần lặp, hay lớp ký tự viết tắt; chỉ nhận chữ ASCII.
    const bad = rules.filter(({ trigger: t }) => {
      const plain = t['url-filter'].replace(/\\[^a-zA-Z0-9]/g, '').replace(/\[[^\]]*\]/g, '');
      const domains = [...(t['if-domain'] ?? []), ...(t['unless-domain'] ?? [])];
      return !t['url-filter'] || /[^\x20-\x7e]/.test(t['url-filter']) || /[|{}\\]/.test(plain) || domains.some((d) => !/^\*[a-z0-9._-]+$/.test(d)) || (t['if-domain'] && t['unless-domain'])
        || t['resource-type']?.length === 0;
    });
    expect(bad.slice(0, 5)).toEqual([]);
  });
  it('chỉ gửi kiểu ẩn cho những tên trang có; trang được miễn thì không', () => {
    const hiding = new Hiding({ generic: ['.qc', '.qc > a', '#hop', '[data-qc]'], specific: { 'a.vn': ['.rieng'], 'g.*': ['.moi-duoi'] }, unhide: { 'b.vn': ['.qc'] }, noGeneric: ['c.vn'], noHiding: ['d.vn'] });
    expect(hiding.start('www.a.vn')).toEqual({ css: '.rieng{display:none!important}\n[data-qc]{display:none!important}', more: true });
    expect(hiding.start('g.com').css).toContain('.moi-duoi');
    expect(hiding.for('a.vn', ['.qc', '.khac'])).toBe('.qc{display:none!important}\n.qc > a{display:none!important}');
    expect(hiding.for('b.vn', ['.qc'])).toBe('.qc > a{display:none!important}');
    expect(hiding.start('c.vn').more).toBe(false);
    expect(hiding.start('d.vn')).toEqual({ css: '', more: false });
  });
  it('tắt và bật lại cho một trang, kể cả trang trên máy', () => {
    for (const url of ['https://www.a.vn/x', 'http://localhost:8123/quang-cao']) {
      const allowed = toggleAdsOn(url, []);
      expect(adsBlockedOn(url, { blockAds: true, adsAllowed: allowed })).toBe(false);
      expect(toggleAdsOn(url, allowed)).toEqual([]);
      expect(adsBlockedOn(url, { blockAds: true, adsAllowed: [] })).toBe(true);
    }
  });
});

describe('mật khẩu trên điện thoại', () => {
  it('kho hỏng hay bị sửa thì bỏ mục sai; nhập file không tạo mục trùng', () => {
    expect(readVault(null)).toEqual(EMPTY_VAULT);
    const good = { id: '1', origin: 'https://a.vn', username: 'an', password: 'x', used: 0 };
    expect(readVault(JSON.stringify({ logins: [good, { ...good, origin: 'javascript:1' }, { ...good, password: 5 }], never: ['https://b.vn', 'b'] }))).toEqual({ logins: [good], never: ['https://b.vn'] });
    const vault = putLogin(EMPTY_VAULT, { origin: 'https://a.vn', username: 'an', password: 'x', used: 0 });
    const entry = { url: 'https://a.vn/dang-nhap', username: 'an', password: 'x' };
    const result = importLogins(vault, [entry, { ...entry, username: 'binh' }, { ...entry, url: 'android://app' }]);
    expect([result.added, result.skipped, result.vault.logins.length]).toEqual([1, 1, 2]);
  });
});
