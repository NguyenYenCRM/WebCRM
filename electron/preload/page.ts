/**
 * Chạy cạnh mỗi website, trong thế giới riêng mà mã của trang không thấy và không gọi được.
 * Chỉ làm một việc: nhận ra ô đăng nhập để hỏi lưu và điền mật khẩu. Không đưa thứ gì vào window của trang.
 */
import { ipcRenderer, webFrame } from 'electron';
import { watchLogins } from '../../shared/login-form';
import { PAGE, type PageFill } from '../../shared/page-passwords';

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
