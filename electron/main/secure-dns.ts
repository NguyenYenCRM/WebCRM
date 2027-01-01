import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { app, session } from 'electron';
import type { Preferences } from '../../shared/settings';

const TIMEOUT_MS = 4000;
/** Dùng địa chỉ số, vì tên của chính máy chủ DNS bảo mật cũng có thể bị chặn. */
const SERVERS = ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'];
const QUESTIONS = ['https://1.1.1.1/dns-query', 'https://8.8.8.8/resolve'];

/** Không tìm thấy tên: -105, -137 và nhóm lỗi DNS -800. */
const isNameError = (code: number): boolean => code === -105 || code === -137 || (code <= -800 && code > -900);
/** Tên bị trả về sai chỗ thì lộ ra thành lỗi kết nối hoặc sai chứng chỉ. */
const WRONG_PLACE_CODES = new Set([-7, -100, -101, -102, -104, -107, -109, -118, -200, -202, -324]);

const reserved = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const) reserved.addSubnet(net, bits);
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10]] as const) reserved.addSubnet(net, bits, 'ipv6');

/** Địa chỉ của một máy trên Internet, không phải máy này hay mạng nội bộ. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  return family !== 0 && !reserved.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

/** Tên miền công khai trong địa chỉ web. Tên trong mạng nội bộ không được gửi ra ngoài để hỏi. */
export function publicHost(url: string): string | null {
  if (!/^https?:/i.test(url) || !URL.canParse(url)) return null;
  const host = new URL(url).hostname.replace(/\.$/, '');
  if (!host.includes('.') || host.startsWith('[') || isIP(host)) return null;
  return /\.(local|localhost|internal|intranet|lan|home|corp|arpa)$/.test(host) ? null : host;
}

/** DNS của mạng có đang giấu hay trả sai địa chỉ không, so với câu trả lời của DNS bảo mật. */
export function looksBlocked(code: number, system: readonly string[], secure: readonly string[]): boolean {
  if (!secure.some(isPublicAddress)) return false;
  // Trang lớn có nhiều địa chỉ khác nhau là thường, nên chỉ nghi ngờ khi trang đã không mở được (mã lỗi đã được lọc).
  return isNameError(code) || !system.some((address) => secure.includes(address));
}

export type Rescue = 'secure' | 'system' | null;

/**
 * Mở các trang mà DNS của mạng chặn, bằng DNS qua HTTPS. Electron chỉ có một bộ phân giải tên cho cả ứng dụng,
 * nên như sáng/tối, lựa chọn đi theo hồ sơ của cửa sổ đang dùng.
 */
export class SecureDns {
  private mode: Preferences['privacy.secureDns'] = 'off';
  private secure = false;

  setMode(mode: Preferences['privacy.secureDns']): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.use(mode === 'always');
  }

  private use(secure: boolean): void {
    if (secure === this.secure) return;
    this.secure = secure;
    // Chế độ "secure" vẫn theo file hosts của máy. "automatic" là mặc định của Electron: DNS của mạng.
    app.configureHostResolver(secure ? { secureDnsMode: 'secure', secureDnsServers: SERVERS } : { secureDnsMode: 'automatic', secureDnsServers: [] });
  }

  /**
   * Trang vừa không mở được: có nên đổi DNS rồi mở lại không. Trả về null ngay khi lỗi không thể do DNS,
   * để trang lỗi hiện luôn; nếu không thì trả về loại DNS vừa chuyển sang.
   */
  rescue(url: string, code: number): Promise<Rescue> | null {
    if (this.mode === 'off') return null;
    const before = this.secure;
    const nameError = isNameError(code);
    const host = publicHost(url);
    if (before) {
      // Tên chỉ có trong mạng nội bộ, hoặc mạng này không cho tới máy chủ DNS bảo mật: quay về DNS của mạng.
      if (!nameError || !URL.canParse(url)) return null;
      return this.finish(before, this.askSystem(new URL(url).hostname).then((found) => found.length > 0));
    }
    if (!host || (!nameError && !WRONG_PLACE_CODES.has(code))) return null;
    return this.finish(before, Promise.all([this.askSystem(host), this.askSecure(host)]).then(([system, secure]) => looksBlocked(code, system, secure)));
  }

  private async finish(before: boolean, shouldSwitch: Promise<boolean>): Promise<Rescue> {
    const agreed = await shouldSwitch;
    if (this.mode === 'off') return null;
    // Một tab khác có thể đã đổi DNS trong lúc chờ; khi đó chỉ cần mở lại.
    if (this.secure === before) {
      if (!agreed) return null;
      this.use(!before);
    }
    return this.secure ? 'secure' : 'system';
  }

  /** Hỏi thẳng hệ điều hành, không qua bộ phân giải của Chromium đang được đổi qua lại. */
  private async askSystem(host: string): Promise<string[]> {
    const answer = lookup(host, { all: true }).then((found) => found.map((a) => a.address), () => []);
    return Promise.race([answer, new Promise<string[]>((done) => setTimeout(done, TIMEOUT_MS, []))]);
  }

  private async askSecure(host: string): Promise<string[]> {
    const ask = async (server: string): Promise<string[]> => {
      const response = await session.fromPartition('webcrm-dns').fetch(`${server}?name=${encodeURIComponent(host)}&type=A`, {
        headers: { accept: 'application/dns-json' }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (!response.ok) throw new Error(String(response.status));
      const { Answer } = (await response.json()) as { Answer?: { type: number; data: string }[] };
      return (Answer ?? []).filter((a) => a.type === 1).map((a) => String(a.data));
    };
    return Promise.any(QUESTIONS.map(ask)).catch(() => []);
  }
}
