import { Search } from 'lucide-react';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { SidebarHeader } from '@/components/ui/sidebar';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { useSettingsStore } from '@/store/settings';
import { cn } from '@/lib/utils';
import { SettingsWorker } from './SettingsWorker';
import { SETTINGS_TABS } from './settings-tabs';

function Pages({ worker = false }: { worker?: boolean }) {
  const active = useSettingsStore((s) => s.activeTab);
  const search = useSettingsStore((s) => s.search);
  const open = useSettingsStore((s) => s.setActiveTab);
  return SETTINGS_TABS.filter((tab) => !!tab.perWorker === worker).map(({ id, label, icon: Icon }) => {
    const selected = active === id && !search.trim();
    return (
      <button
        key={id}
        type="button"
        aria-current={selected ? 'page' : undefined}
        data-testid={'settings-nav-' + id}
        onClick={() => open(id)}
        className={cn(
          'flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-body focus-visible:focus-line-inset',
          selected
            ? 'bg-chrome-selected font-semibold'
            : 'text-muted-foreground hover:bg-sidebar-accent hover:text-foreground',
        )}
      >
        <Icon size={14} className="shrink-0" />
        {label}
      </button>
    );
  });
}

export function SettingsSidebar() {
  const search = useSettingsStore((s) => s.search);
  return (
    <>
      <SidebarHeader>
        <span className="px-1 text-base font-semibold">Settings</span>
        <InputGroup className="h-8">
          <InputGroupAddon>
            <Search aria-hidden className="size-3.5" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Find a setting"
            placeholder="Find a setting"
            data-testid="settings-search"
            value={search}
            onChange={(e) => useSettingsStore.setState({ search: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') useSettingsStore.setState({ search: '' });
            }}
          />
        </InputGroup>
      </SidebarHeader>
      <SidebarScrollRegion>
        <nav aria-label="Settings" className="flex flex-col gap-0.5 px-2">
          <h2 className="px-2 py-1 text-label text-muted-foreground">App</h2>
          <Pages />
          <div className="mt-4 px-2 py-1 text-label text-muted-foreground">
            <SettingsWorker />
          </div>
          <Pages worker />
        </nav>
      </SidebarScrollRegion>
    </>
  );
}
