import { create } from 'zustand';
import type { PendingExtension } from '../../shared/extensions';
import { errorText } from '../utils/errors';

type Install =
  | { step: 'none' }
  | { step: 'loading' }
  | { step: 'review'; pending: PendingExtension; busy: boolean; error: string | null }
  | { step: 'message'; title: string; text: string };

/** Việc cài đang diễn ra trong cửa sổ này, bắt đầu từ trang cài đặt hoặc từ thanh công cụ. */
export const useInstall = create<{ install: Install }>(() => ({ install: { step: 'none' } }));
const set = (install: Install): void => useInstall.setState({ install });

export function closeInstall(): void {
  const { install } = useInstall.getState();
  if (install.step === 'review' && !install.busy) void window.webcrm.extensions.cancel(install.pending.token);
  set({ step: 'none' });
}

/** `none`: câu báo khi không có gì để cài, ví dụ đang là bản mới nhất. */
export async function startInstall(find: () => Promise<PendingExtension | null>, none?: string): Promise<void> {
  if (useInstall.getState().install.step !== 'none') return;
  set({ step: 'loading' });
  try {
    const pending = await find();
    // Người dùng đã đóng hộp thoại trong lúc chờ.
    if (useInstall.getState().install.step !== 'loading') return void (pending && window.webcrm.extensions.cancel(pending.token));
    if (pending) set({ step: 'review', pending, busy: false, error: null });
    else set(none ? { step: 'message', title: 'Tiện ích', text: none } : { step: 'none' });
  } catch (error) {
    if (useInstall.getState().install.step === 'loading') set({ step: 'message', title: 'Chưa thêm được tiện ích', text: errorText(error) });
  }
}

export async function confirmInstall(): Promise<void> {
  const { install } = useInstall.getState();
  if (install.step !== 'review' || install.busy) return;
  set({ ...install, busy: true, error: null });
  try {
    await window.webcrm.extensions.confirm(install.pending.token);
    set({ step: 'none' });
  } catch (error) {
    set({ step: 'message', title: 'Chưa thêm được tiện ích', text: errorText(error) });
  }
}
