import { expect, it } from 'vitest';
import { displayUrl } from '../../src/utils/display-url';

it.each([
  ['https://example.com/', 'example.com'],
  ['http://example.com/', 'http://example.com/'],
  ['https://vi.wikipedia.org/wiki/Trang_Ch%C3%ADnh', 'vi.wikipedia.org/wiki/Trang_Chính'],
  ['https://a.vn/%E2%80%AEx%20y', 'a.vn/%E2%80%AEx%20y'],
  ['https://a.vn/100%', 'a.vn/100%'],
  ['', '']
])('%s', (url, expected) => expect(displayUrl(url)).toBe(expected));
