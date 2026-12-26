import { useState } from 'react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { cn } from '../../../../lib/utils';
import { useSettingsStore } from '../../../../store/settings';
import { useAdapters } from '../../../../store/adapters';
import { updateGeneralSettings } from '../../../../lib/api/settings';
import { SessionDefaults } from './SessionDefaults';
import { SaveError, saveErrorMessage } from '../shared/SaveError';
import { ProviderConfigForm } from './ProviderConfigForm';
import { ProviderCliVersion } from './ProviderCliVersion';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface ProvidersPaneProps {
  port: number;
}

const AUTO = '__auto__';

/** Which adapter seeds a new chat. `null` (the "Auto" option) auto-picks the first installed adapter. */
function DefaultProviderPicker({ port }: { port: number }) {
  const defaultAdapterId = useSettingsStore((s) => s.general.defaultAdapterId);
  const loadGeneral = useSettingsStore((s) => s.loadGeneral);
  // The saved default stays listed while its CLI is missing, or the control would show nothing.
  const choices = useAdapters().filter((a) => a.installed || a.id === defaultAdapterId);
  const [saveError, setSaveError] = useState<string | null>(null);

  function handleChange(v: string) {
    const value = v === AUTO ? null : v;
    setSaveError(null);
    updateGeneralSettings(port, { defaultAdapterId: value })
      .then(() => loadGeneral({ ...useSettingsStore.getState().general, defaultAdapterId: value }))
      .catch((err: unknown) => {
        console.warn('[settings/ProvidersPane]', err);
        setSaveError(saveErrorMessage(err));
      });
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-4">
        <span className="text-sm text-muted-foreground">Default provider</span>
        <Select value={defaultAdapterId ?? AUTO} onValueChange={handleChange}>
          <SelectTrigger size="sm" data-testid="settings-default-provider-select">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={AUTO} data-testid="settings-default-provider-option-auto">
              Auto (first installed)
            </SelectItem>
            {choices.map((a) => (
              <SelectItem key={a.id} value={a.id} data-testid={`settings-default-provider-option-${a.id}`}>
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <SaveError message={saveError} />
    </div>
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

function ProviderRow({ adapter, port }: { adapter: AdapterInfo; port: number }) {
  const { id, name } = adapter;
  const selected = useSettingsStore((s) => s.selectedProvider);
  const select = useSettingsStore((s) => s.setSelectedProvider);
  const executable = useSettingsStore((s) => s.providers[id]?.resolvedExecutable);
  const { text, tone } = cliStatus(adapter);
  const open = selected === id;
  return (
    <section className="border-t py-2">
      <button
        className="grid w-full gap-1 py-2 text-left focus-visible:focus-line"
        data-testid={'settings-provider-header-' + id}
        aria-expanded={open}
        onClick={() => select(open ? null : id)}
      >
        <span className="text-title font-medium">{name}</span>
        <span className={cn('text-meta break-all', tone === 'broken' ? 'text-fail' : 'text-muted-foreground')}>
          {executable?.valid ? [executable.version, executable.path].filter(Boolean).join(' · ') : text}
        </span>
      </button>
      {open && (
        <>
          <ProviderCliVersion port={port} adapterId={id} />
          <ProviderConfigForm port={port} adapterId={id} label={name} adapter={adapter} />
        </>
      )}
    </section>
  );
}

export function ProvidersPane({ port }: ProvidersPaneProps) {
  const adapters = useAdapters();
  return (
    <div data-testid="settings-pane-providers" className="flex flex-col gap-3">
      <SessionDefaults adapters={adapters} port={port} />
      <DefaultProviderPicker port={port} />
      {adapters.map((adapter) => (
        <ProviderRow key={adapter.id} adapter={adapter} port={port} />
      ))}
    </div>
  );
}
