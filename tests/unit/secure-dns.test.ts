import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SecureDns } from '../../electron/main/secure-dns';
import { isPublicAddress, looksBlocked, publicHost } from '../../shared/dns';

const net = vi.hoisted(() => ({ system: [] as string[], secure: null as string[] | null, modes: [] as string[], asked: [] as string[] }));
vi.mock('node:dns/promises', () => ({ lookup: async () => { if (net.system.length === 0) throw new Error('ENOTFOUND'); return net.system.map((address) => ({ address })); } }));
vi.mock('electron', () => ({
  app: { configureHostResolver: (o: { secureDnsMode: string }) => net.modes.push(o.secureDnsMode) },
  session: { fromPartition: () => ({ fetch: async (url: string) => {
    net.asked.push(url);
    if (!net.secure) throw new Error('mất mạng');
    return Response.json({ Status: 0, Answer: [{ type: 5, data: 'cdn.vn.' }, ...net.secure.map((data) => ({ type: 1, data }))] });
  } }) }
}));
beforeEach(() => Object.assign(net, { system: [], secure: ['151.101.0.81'], modes: [], asked: [] }));
const dns = (mode: 'auto' | 'always' | 'off'): SecureDns => { const d = new SecureDns(); d.setMode(mode); return d; };
const PAGE = 'https://www.bbc.com/vietnamese';

describe('nhận ra trang bị chặn DNS', () => {
  it('phân biệt địa chỉ Internet với máy này và mạng nội bộ', () => {
    expect(['151.101.0.81', '172.15.0.1', '100.63.1.1'].every(isPublicAddress)).toBe(true);
    expect(['127.0.0.1', '0.0.0.0', '10.1.1.1', '192.168.1.1', '172.20.0.1', '::1', 'fe80::1', 'abc'].some(isPublicAddress)).toBe(false);
  });
  it('không hỏi ra ngoài về tên nội bộ', () => {
    expect(publicHost(PAGE)).toBe('www.bbc.com');
    for (const url of ['http://may-in/', 'http://nas.local/', 'http://192.168.1.1/', 'http://[::1]/', 'http://crm.lan/', 'webcrm://newtab']) expect(publicHost(url), url).toBeNull();
  });
  it('so câu trả lời của mạng với DNS bảo mật', () => {
    expect(looksBlocked(true, [], ['1.2.3.4'])).toBe(true);
    expect(looksBlocked(false, ['127.0.0.1'], ['1.2.3.4'])).toBe(true);
    expect(looksBlocked(false, ['1.2.3.4'], ['1.2.3.4'])).toBe(false);
    expect(looksBlocked(true, [], [])).toBe(false);
    expect(looksBlocked(true, [], ['127.0.0.1'])).toBe(false);
  });
});

describe('đổi DNS', () => {
  it('tự động: chuyển sang DNS bảo mật khi mạng giấu hoặc trả sai địa chỉ', async () => {
    expect(await dns('auto').rescue(PAGE, -105)).toBe('secure');
    net.system = ['127.0.0.1'];
    expect(await dns('auto').rescue(PAGE, -102)).toBe('secure');
    expect(net.modes).toEqual(['secure', 'secure']);
  });
  it('giữ nguyên khi gõ sai tên, trang hỏng thật, hoặc không hỏi được', async () => {
    net.secure = [];
    expect(await dns('auto').rescue(PAGE, -105)).toBeNull();
    net.secure = null;
    expect(await dns('auto').rescue(PAGE, -105)).toBeNull();
    Object.assign(net, { system: ['151.101.0.81'], secure: ['151.101.0.81'] });
    expect(await dns('auto').rescue(PAGE, -118)).toBeNull();
    expect(net.modes).toEqual([]);
  });
  it('không hỏi gì khi lỗi không liên quan hoặc đã tắt', () => {
    expect(dns('auto').rescue(PAGE, -106)).toBeNull();
    expect(dns('auto').rescue('http://nas.local/', -105)).toBeNull();
    expect(dns('off').rescue(PAGE, -105)).toBeNull();
    expect(net.asked).toEqual([]);
  });
  it('đang dùng DNS bảo mật: quay về DNS của mạng cho tên chỉ mạng đó biết', async () => {
    const d = dns('always');
    expect(await d.rescue('http://khong-co.vn/', -105)).toBeNull();
    net.system = ['10.0.0.5'];
    expect(await d.rescue('http://crm.congty.vn/', -105)).toBe('system');
    expect(net.modes).toEqual(['secure', 'automatic']);
    expect(net.asked).toEqual([]);
  });
  it('hai tab cùng hỏng: đổi một lần, cả hai mở lại; tắt giữa chừng thì thôi', async () => {
    const d = dns('auto');
    expect(await Promise.all([d.rescue(PAGE, -105), d.rescue('https://rfa.org/', -105)])).toEqual(['secure', 'secure']);
    expect(net.modes).toEqual(['secure']);
    const e = dns('auto');
    const attempt = e.rescue(PAGE, -105);
    e.setMode('off');
    expect(await attempt).toBeNull();
  });
});
