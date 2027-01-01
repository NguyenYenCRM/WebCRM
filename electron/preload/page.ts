/**
 * Chạy cạnh mỗi website, trong thế giới riêng mà mã của trang không thấy và không gọi được.
 * Nhận ra ô đăng nhập để hỏi lưu và điền mật khẩu. Không đưa hàm nào vào window của trang; riêng trang đăng nhập Google thì
 * navigator.userAgent mang tên WebCRM, cho khớp với tên đã gửi lên máy chủ.
 */
import { ipcRenderer, webFrame } from 'electron';
import { IDENTIFY_HOST, withOwnName } from '../../shared/identity';
import { watchLogins } from '../../shared/login-form';
import { PAGE, type PageFill } from '../../shared/page-passwords';

if (location.hostname === IDENTIFY_HOST) {
  const name = JSON.stringify(withOwnName(navigator.userAgent));
  void webFrame.executeJavaScript(`Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ${name}, configurable: true, enumerable: true }); 0`);
}
if (/^https?:$/.test(location.protocol)) {
  const watcher = watchLogins({
    form: (form) => ipcRenderer.invoke(PAGE.form, form) as Promise<PageFill | null>,
    gone: () => ipcRenderer.send(PAGE.gone),
    field: (field) => ipcRenderer.send(PAGE.field, field),
    typing: () => ipcRenderer.send(PAGE.typing),
    submit: (submit) => ipcRenderer.send(PAGE.submit, submit),
    username: (value) => ipcRenderer.send(PAGE.username, value),
    zoom: () => webFrame.getZoomFactor()
  });
  ipcRenderer.on(PAGE.fill, (_e, values: PageFill) => watcher.fill(values));
  ipcRenderer.on(PAGE.generated, (_e, password: string) => watcher.generated(password));
}
