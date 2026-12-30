import { useSettingsStore, type SettingsTab } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';

/** Shows Settings, on `tab` when given. The sidebar opens with it: that is where the categories are. */
export function openSettings(tab?: SettingsTab): void {
  if (tab) useSettingsStore.getState().setActiveTab(tab);
  useUiPrefs.getState().setSidebarView('settings');
  useUiPrefs.getState().setSidebarVisible(true);
}
