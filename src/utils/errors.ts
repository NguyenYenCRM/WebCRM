/** Electron thêm tiền tố kỹ thuật vào lỗi IPC; chỉ giữ câu cuối dành cho người dùng. */
export function errorText(reason: unknown): string {
  return String(reason).split('Error: ').at(-1) || 'Không thực hiện được.';
}
