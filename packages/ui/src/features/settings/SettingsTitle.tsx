import { ChevronRight } from 'lucide-react';
import { useSettingsStore } from '@/store/settings';
import { SETTINGS_TABS } from './settings-tabs';

export function SettingsTitle() {
  const active = useSettingsStore((s) => s.activeTab);
  const searching = useSettingsStore((s) => !!s.search.trim());
  if (searching) return <>Settings</>;
  return (
    <>
      <span className="font-normal text-muted-foreground">Settings</span>
      <ChevronRight aria-hidden className="mx-1.5 inline size-3.5 text-muted-foreground" />
      {SETTINGS_TABS.find((t) => t.id === active)?.label}
    </>
  );
}
