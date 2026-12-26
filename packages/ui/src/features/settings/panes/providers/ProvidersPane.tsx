import { SettingsSection } from '../shared/SettingsSection';
import { SearchRows, matches, topics } from '../../settings-search';
import { useContext, useRef, useState } from 'react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { cn } from '../../../../lib/utils';
import { useSettingsStore } from '../../../../store/settings';
import { useAdapters } from '../../../../store/adapters';
import { updateGeneralSettings } from '../../../../lib/api/settings';
import { useLocalSetup } from '@/features/provider-setup/use-local-setup';
import { ProviderCliVersion } from './ProviderCliVersion';
import { FadeLabel } from '@/components/ui/fade-label';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { SessionDefaults } from './SessionDefaults';
import { saveErrorMessage } from '../shared/SaveError';
import { ProviderConfigForm } from './ProviderConfigForm';
import { PickerRow } from '../shared/PickerRow';

interface ProvidersPaneProps {
  port: number;
}

const AUTO = 'auto';

/** Which adapter seeds a new chat. `null` (the "Auto" option) auto-picks the first installed adapter. */
function DefaultProviderPicker({ port }: { port: number }) {
  const defaultAdapterId = useSettingsStore((s) => s.general.defaultAdapterId);
  const patchGeneral = useSettingsStore((s) => s.patchGeneral);
  // The saved default stays listed while its CLI is missing, or the control would show nothing.
  const choices = useAdapters().filter((a) => a.installed || a.id === defaultAdapterId);
  const [saveError, setSaveError] = useState<string | null>(null);

  function handleChange(v: string) {
    const value = v === AUTO ? null : v;
    setSaveError(null);
    const sameWorker = sameWorkerCheck();
    updateGeneralSettings(port, { defaultAdapterId: value })
      .then(() => {
        if (sameWorker()) patchGeneral({ defaultAdapterId: value });
      })
      .catch((err: unknown) => {
        console.warn('[settings/ProvidersPane]', err);
        setSaveError(saveErrorMessage(err));
      });
  }

  return (
    <PickerRow
      label="Default provider"
      description="Used when you start a session without choosing a provider."
      error={saveError}
      prefix="settings-default-provider"
      current={defaultAdapterId ?? AUTO}
      options={[
        { id: AUTO, label: 'Auto (first installed)' },
        ...choices.map((adapter) => ({ id: adapter.id, label: adapter.name })),
      ]}
      onSelect={handleChange}
    />
  );
}

interface CliStatus {
  text: string;
  tone: 'ok' | 'broken' | 'absent';
}

/** The last check's verdict. Sessions start exactly the path the user set, so a broken one is
 *  reported even when PATH holds a working CLI. */
function cliStatus({ installed, executableSource }: AdapterInfo): CliStatus {
  if (executableSource === 'config') {
    return installed ? { text: 'Using your path', tone: 'ok' } : { text: 'Your path does not work', tone: 'broken' };
  }
  if (!installed) return { text: 'Not installed', tone: 'absent' };
  return { text: executableSource === 'fallback' ? 'Installed' : 'Found on PATH', tone: 'ok' };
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
      pathField={pathField}
      local={local}
    />
  );
  if (search && !matches(search.query, search.page, name, 'program update version install sign in path'))
    return <SettingsSection title={name}>{form}</SettingsSection>;
  return (
    <section data-setting-row="" className="border-t py-2">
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
      {open && (search ? <SearchRows.Provider value={{ ...search, group: name }}>{form}</SearchRows.Provider> : form)}
    </section>
  );
}

export function ProvidersPane({ port }: ProvidersPaneProps) {
  const adapters = useAdapters();
  const search = useContext(SearchRows);
  const filtered = adapters.filter((a) => !search || matches(search.query, search.page, a.name, topics.providers));
  return (
    <div data-testid="settings-pane-providers" className="flex flex-col gap-3">
      <SessionDefaults adapters={adapters} port={port} />
      <DefaultProviderPicker port={port} />
      {filtered.length > 0 && <ProviderList adapters={filtered} port={port} />}
    </div>
  );
}

function ProviderList({ adapters, port }: ProvidersPaneProps & { adapters: AdapterInfo[] }) {
  const local = useLocalSetup();
  return adapters.map((adapter) => <ProviderRow local={local} key={adapter.id} adapter={adapter} port={port} />);
}

type HeaderProps = RowProps & { open: boolean; toggle: () => void; edit: () => void; focusEdited: () => void };
function ProgramHeader({ adapter, port, local, open, toggle, edit, focusEdited }: HeaderProps) {
  const { id, name } = adapter;
  const executable = useSettingsStore((s) => s.providers[id]?.resolvedExecutable);
  const { text, tone } = cliStatus(adapter);
  const row = local?.rows.find((r) => r.provider === id);
  const Chevron = open ? ChevronDown : ChevronRight;
  const path = executable?.valid && adapter.installed ? executable.path : undefined;
  const detail = path && executable?.version ? executable.version : text;

  return (
    <ProviderCliVersion
      port={port}
      adapterId={id}
      edit={edit}
      focusEdited={focusEdited}
      path={path}
      header={(version) => (
        <button
          className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left focus-visible:focus-line"
          data-testid={'settings-provider-header-' + id}
          aria-expanded={open}
          onClick={toggle}
        >
          <Chevron size={14} className="shrink-0 text-muted-foreground" />
          <span className="grid min-w-0 gap-1">
            <FadeLabel className="text-title font-medium">{name}</FadeLabel>
            <FadeLabel className={cn('text-meta', tone === 'broken' ? 'text-fail' : 'text-muted-foreground')}>
              {tone === 'ok' && version ? version : detail}
              {row?.installed && row.account === 'signed-out' && tone === 'ok' && ' · Needs sign-in'}
              {path && ' · ' + path}
            </FadeLabel>
          </span>
        </button>
      )}
    />
  );
}
