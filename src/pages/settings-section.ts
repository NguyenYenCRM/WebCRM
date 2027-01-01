import { create } from 'zustand';

export type SettingsSection = 'general' | 'appearance' | 'newtab' | 'search' | 'downloads' | 'privacy' | 'passwords' | 'safety' | 'profiles' | 'sync' | 'extensions' | 'ai' | 'about';

export const useSettingsSection = create<{ section: SettingsSection }>(() => ({ section: 'general' }));

export function showSettingsSection(section: SettingsSection): void {
  useSettingsSection.setState({ section });
  void window.webcrm.command('open-settings');
}
