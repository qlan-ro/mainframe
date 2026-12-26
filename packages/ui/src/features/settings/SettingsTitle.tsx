import { useSettingsStore } from '@/store/settings';
import { SETTINGS_TABS } from './settings-tabs';
export function SettingsTitle() {
  const active = useSettingsStore((s) => s.activeTab);
  const searching = useSettingsStore((s) => !!s.search.trim());
  return <>Settings › {searching ? 'Search' : SETTINGS_TABS.find((t) => t.id === active)?.label}</>;
}
