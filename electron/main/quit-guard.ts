import { spawn } from 'node:child_process';

/** Lúc bình thường ứng dụng thoát dưới 1 giây, máy rất bận thì vài giây. */
const PATIENCE_SECONDS = 15;

const WATCH = `trap '' HUP TERM
n=0
while kill -0 "$1" 2>/dev/null; do
  [ $n -ge $(($2 * 5)) ] && kill -9 "$1" && exit
  n=$((n+1))
  sleep 0.2
done`;

/**
 * Trên Mac, Chromium chờ các việc nền ghi xong mới thoát, mà các việc đó chạy ở mức ưu tiên thấp nhất:
 * máy bận thì macOS có thể không cho chúng chạy, và WebCRM đứng yên không cửa sổ, không mở lại được, không cập nhật được.
 * Lúc đó mã của WebCRM không còn chạy nên phải nhờ một tiến trình khác. Chỉ gọi khi dữ liệu đã được lưu và đóng.
 */
export function endIfStuck(pid = process.pid, seconds = PATIENCE_SECONDS): void {
  const child = spawn('/bin/sh', ['-c', WATCH, 'webcrm', String(pid), String(seconds)], { detached: true, stdio: 'ignore', cwd: '/' });
  child.on('error', (error) => console.error('[webcrm] Canh lúc thoát:', error));
  child.unref();
}
