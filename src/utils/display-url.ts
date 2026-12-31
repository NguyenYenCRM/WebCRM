/**
 * Dạng rút gọn của địa chỉ khi không gõ: bỏ "https://", hiện chữ có dấu thay cho %C3%AD.
 * http:// luôn được giữ vì là kết nối không mã hóa. Khoảng trắng và ký tự ẩn giữ nguyên
 * dạng mã hóa để địa chỉ không thể giả dạng nội dung khác.
 */
export function displayUrl(url: string): string {
  const short = url.replace(/^https:\/\//, '').replace(/^([^/?#]+)\/$/, '$1');
  try {
    return decodeURI(short).replace(/[\s\p{C}]/gu, encodeURIComponent);
  } catch {
    return short;
  }
}
