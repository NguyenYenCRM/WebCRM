/**
 * Bổ sung các API chrome.* mà Electron chưa có, chỉ cho trang và phần chạy nền của tiện ích.
 * Website cũng nạp file này nhưng thư viện dừng ngay khi địa chỉ không phải chrome-extension://.
 */
import 'electron-chrome-extensions/preload';
