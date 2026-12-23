import { useState } from 'react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { cn } from '../../../../lib/utils';
import { useSettingsStore } from '../../../../store/settings';
import { useAdapters } from '../../../../store/adapters';
import { updateGeneralSettings } from '../../../../lib/api/settings';
import { providerDotColor } from '../../../shared/provider-avatar';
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

const DOT_TONE = { ok: 'bg-success', broken: 'bg-fail', absent: 'bg-muted-foreground' };

/** Avatar tile + name + CLI status row that anchors each provider pane. */
function ProviderHeader({ adapter }: { adapter: AdapterInfo }) {
  const { text, tone } = cliStatus(adapter);
  return (
    <div data-testid={`settings-provider-header-${adapter.id}`} className="flex items-center gap-3">
      <span
        // Brand hue inline: it is a literal in provider-avatar.ts, not a token.
        style={{ backgroundColor: providerDotColor(adapter.id) ?? 'var(--muted-foreground)' }}
        className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white"
      >
        {adapter.name.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0">
        <h3 className="text-base font-semibold text-foreground">{adapter.name}</h3>
        <div className="flex items-center gap-1.5">
          <span className={cn('size-1.5 rounded-full', DOT_TONE[tone])} />
          <span role="status" className={cn('text-xs', tone === 'broken' ? 'text-fail' : 'text-muted-foreground')}>
            {text}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Reads `selectedProvider` from the store, fetches the adapter list from the daemon,
 *  finds the matching AdapterInfo, and renders the form. */
export function ProvidersPane({ port }: ProvidersPaneProps) {
  const selectedProvider = useSettingsStore((s) => s.selectedProvider);
  const adapters = useAdapters();

  const adapter = adapters.find((a) => a.id === selectedProvider);

  return (
    <div data-testid="settings-pane-providers" className="flex flex-col gap-4">
      <DefaultProviderPicker port={port} />
      {!selectedProvider && (
        <p className="text-sm text-muted-foreground">Select a provider from the sidebar to configure it.</p>
      )}
      {selectedProvider && !adapter && adapters.length > 0 && (
        <p className="text-sm text-muted-foreground">Provider &ldquo;{selectedProvider}&rdquo; not found.</p>
      )}
      {selectedProvider && adapter && (
        <>
          <ProviderHeader adapter={adapter} />
          <ProviderCliVersion port={port} adapterId={selectedProvider} />
          <ProviderConfigForm
            key={adapter.id}
            port={port}
            adapterId={adapter.id}
            label={adapter.name}
            adapter={adapter}
          />
        </>
      )}
    </div>
  );
}
