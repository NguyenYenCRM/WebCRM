/** Mở lại trang bị DNS của mạng chặn bằng DNS qua HTTPS, như bản máy tính. */
import { looksBlocked, publicHost } from '../../../shared/dns';
import { nativeFetch } from './http';
import { native, type Ready } from './native';

/** Dùng địa chỉ số, vì tên của chính máy chủ DNS bảo mật cũng có thể bị chặn. */
const QUESTIONS = ['https://1.1.1.1/dns-query', 'https://8.8.8.8/resolve'];
const TIMEOUT_MS = 4000;
/** Mã lỗi của WebViewClient và của NSURLError; tên trả về sai chỗ thì lộ ra thành lỗi kết nối hoặc sai chứng chỉ. */
const CODES: Record<Ready['platform'], { name: string[]; place: string[] }> = {
  android: { name: ['-2'], place: ['-6', '-7', '-8', '-11', 'SSL'] },
  ios: { name: ['-1003', '-1006'], place: ['-1001', '-1004', '-1005', '-1200', '-1202', '-1203', '-1204'] }
};

async function askSecure(host: string): Promise<string[]> {
  const ask = async (server: string): Promise<string[]> => {
    const answer = await nativeFetch(`${server}?name=${encodeURIComponent(host)}&type=A`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!answer.ok) throw new Error(String(answer.status));
    const { Answer } = (await answer.json()) as { Answer?: { type: number; data: string }[] };
    return (Answer ?? []).filter((a) => a.type === 1).map((a) => String(a.data));
  };
  const [first, second] = QUESTIONS.map(ask) as [Promise<string[]>, Promise<string[]>];
  return first.catch(() => second).catch(() => []);
}

/** Trang vừa không mở được có phải do DNS không. null: chắc chắn không, nên trang lỗi được hiện luôn. */
export function blockedByDns(platform: Ready['platform'], url: string, code: string): Promise<boolean> | null {
  const host = publicHost(url);
  const { name, place } = CODES[platform];
  const nameError = name.includes(code);
  if (!host || (!nameError && !place.includes(code))) return null;
  return Promise.all([native('lookup', { host }).catch(() => []), askSecure(host)]).then(([system, secure]) => looksBlocked(nameError, system, secure), () => false);
}
