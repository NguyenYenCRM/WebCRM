/** Nhận ra trang bị DNS của mạng chặn. Dùng chung cho bản máy tính và điện thoại. */

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/;

/** Địa chỉ IPv4 của một máy trên Internet, không phải máy này hay mạng nội bộ. */
export function isPublicAddress(address: string): boolean {
  const [, a = 0, b = 0] = (IPV4.exec(address) ?? []).map(Number);
  if (!a || a === 10 || a === 127 || a >= 224) return false;
  return !((a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168));
}

/** Tên miền công khai trong địa chỉ web. Tên trong mạng nội bộ không được gửi ra ngoài để hỏi. */
export function publicHost(url: string): string | null {
  if (!/^https?:/i.test(url) || !URL.canParse(url)) return null;
  const host = new URL(url).hostname.replace(/\.$/, '');
  if (!host.includes('.') || host.startsWith('[') || IPV4.test(host)) return null;
  return /\.(local|localhost|internal|intranet|lan|home|corp|arpa)$/.test(host) ? null : host;
}

/** DNS của mạng có đang giấu hay trả sai địa chỉ không, so với câu trả lời của DNS bảo mật. `nameError`: trang không mở được vì không có tên. */
export function looksBlocked(nameError: boolean, system: readonly string[], secure: readonly string[]): boolean {
  if (!secure.some(isPublicAddress)) return false;
  // Trang lớn có nhiều địa chỉ khác nhau là thường, nên chỉ nghi ngờ khi trang đã không mở được (mã lỗi đã được lọc).
  return nameError || !system.some((address) => secure.includes(address));
}
