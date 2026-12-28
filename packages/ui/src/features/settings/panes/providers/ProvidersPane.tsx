import { SettingsSection } from '../shared/SettingsSection';
import { SearchRows, matches, topics } from '../../settings-search';
import { useContext, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '../../../../store/settings';
import { useAdapters } from '../../../../store/adapters';
import { useLocalSetup } from '@/features/provider-setup/use-local-setup';
import { DefaultProvider } from './DefaultProvider';
import { ProgramHeader } from './ProgramHeader';
import { ProviderConfigForm } from './ProviderConfigForm';
import { SessionDefaults } from './SessionDefaults';

interface ProvidersPaneProps {
  port: number;
}

type RowProps = { adapter: AdapterInfo; port: number; local?: ReturnType<typeof useLocalSetup> };

export function ProviderRow({ adapter, port, local }: RowProps) {
  const { id, name } = adapter;
  const search = useContext(SearchRows);
  const selected = useSettingsStore((s) => s.selectedProvider === id);
  const open = search !== null || selected;
  const select = useSettingsStore((s) => s.setSelectedProvider);
  const [editing, setEditing] = useState(false);
  const pathField = useRef<HTMLInputElement>(null);
  const form = (
    <ProviderConfigForm
      port={port}
      adapter={adapter}
      editing={editing || !!search}
      choosePath={() => {
        flushSync(() => setEditing(true));
        pathField.current?.focus();
      }}
      pathField={pathField}
      local={local}
    />
  );
  if (search && !matches(search.query, search.page, name, 'program update version install sign in path'))
    return <SettingsSection title={name}>{form}</SettingsSection>;
  return (
    <section data-setting-row="" className="border-t py-2 first:border-t-0">
      <ProgramHeader
        adapter={adapter}
        port={port}
        local={local}
        open={open}
        edit={() => {
          select(id);
          setEditing(true);
        }}
        focusEdited={() => pathField.current?.focus()}
        toggle={() => {
          setEditing(false);
          select(open && !search ? null : id);
          if (search) useSettingsStore.getState().setActiveTab('providers');
        }}
      />
      {open && (
        <div className="pl-9.5">
          {search ? <SearchRows.Provider value={{ ...search, group: name }}>{form}</SearchRows.Provider> : form}
        </div>
      )}
    </section>
  );
}

export function ProvidersPane({ port }: ProvidersPaneProps) {
  const adapters = useAdapters();
  const search = useContext(SearchRows);
  const filtered = adapters.filter((a) => !search || matches(search.query, search.page, a.name, topics.providers));
  return (
    <div data-testid="settings-pane-providers" className="flex flex-col gap-3">
      <SessionDefaults adapters={adapters} port={port}>
        <DefaultProvider port={port} />
      </SessionDefaults>
      {filtered.length > 0 && (
        <EachProvider plain={!!search}>
          <ProviderList adapters={filtered} port={port} />
        </EachProvider>
      )}
    </div>
  );
}

function EachProvider({ plain, children }: { plain: boolean; children: ReactNode }) {
  if (plain) return children;
  return (
    <section className="border-t pt-5">
      <h3 className="text-label font-medium text-muted-foreground">Each provider</h3>
      <div>{children}</div>
    </section>
  );
}

function ProviderList({ adapters, port }: ProvidersPaneProps & { adapters: AdapterInfo[] }) {
  const local = useLocalSetup();
  return adapters.map((adapter) => <ProviderRow local={local} key={adapter.id} adapter={adapter} port={port} />);
}
