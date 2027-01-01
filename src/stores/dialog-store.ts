import { create } from 'zustand';

export type DialogName = 'open-profiles' | 'open-clear-data' | 'search-tabs' | `edit-group:${string}`;

export const useDialogStore = create<{ dialog: DialogName | null }>(() => ({ dialog: null }));
export const openDialog = (dialog: DialogName): void => useDialogStore.setState({ dialog });
export function closeDialog(): void {
  useDialogStore.setState({ dialog: null });
  void window.webcrm.command('focus-page');
}
