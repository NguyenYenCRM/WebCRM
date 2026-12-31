import { describe, expect, it } from 'vitest';
import { buildSearchUrl, isValidSearchTemplate, resolveInput } from '../../shared/address';

const url = (input: string): string | null => {
  const r = resolveInput(input);
  return r?.kind === 'url' ? r.url : null;
};

describe('resolveInput: địa chỉ', () => {
  it.each([
    ['vatican.va', 'https://vatican.va/'],
    ['  example.com  ', 'https://example.com/'],
    ['example.com/a b?c=d', 'https://example.com/a%20b?c=d'],
    ['EXAMPLE.com:8443/x', 'https://example.com:8443/x'],
    ['dantri.com.vn', 'https://dantri.com.vn/'],
    ['http://example.com', 'http://example.com/'],
    ['https://example.com/#a', 'https://example.com/#a'],
    ['localhost:3000', 'http://localhost:3000/'],
    ['192.168.1.1', 'http://192.168.1.1/'],
    ['[::1]:8080/a', 'http://[::1]:8080/a'],
    ['may-in.local', 'http://may-in.local/'],
    ['crm:8080', 'http://crm:8080/'],
    ['crm/dang-nhap', 'http://crm/dang-nhap'],
    ['tênmiền.vn', 'https://xn--tnmin-hsa0954c.vn/'],
    ['about:blank', 'about:blank']
  ])('%s', (input, expected) => expect(url(input)).toBe(expected));
});

describe('resolveInput: từ khóa', () => {
  it.each([
    'thời tiết hà nội', 'node.js', 'file.txt', '3.14', '1.2.3', 'webcrm', 'a@example.com', 'hỏi: đáp', 'c++',
    'javascript:alert(1)', 'data:text/html,x', 'webcrm://ui/index.html', 'chrome://settings', 'what is example.com', '999.1.1.1', 'http://'
  ])('%s', (input) => expect(resolveInput(input)).toEqual({ kind: 'search', query: input }));

  it('dấu ? ở đầu buộc tìm kiếm', () => {
    expect(resolveInput('?example.com')).toEqual({ kind: 'search', query: 'example.com' });
  });
  it('bỏ qua nội dung trống', () => {
    expect(resolveInput('   ')).toBeNull();
    expect(resolveInput('?')).toBeNull();
  });
});

describe('công cụ tìm kiếm', () => {
  it('mã hóa từ khóa, kể cả ký tự $', () => {
    expect(buildSearchUrl('https://x.vn/?q=%s', "a&b=$& ơ")).toBe('https://x.vn/?q=a%26b%3D%24%26%20%C6%A1');
  });
  it.each([
    ['https://x.vn/?q=%s', true], ['http://x.vn/%s', true], ['https://x.vn/', false], ['https://%s.vn/', false],
    ['https://%s.vn/?q=%s', false], ['javascript:alert(%s)', false], ['file:///%s', false], ['x.vn/?q=%s', false]
  ])('%s hợp lệ: %s', (template, ok) => expect(isValidSearchTemplate(template)).toBe(ok));
});
