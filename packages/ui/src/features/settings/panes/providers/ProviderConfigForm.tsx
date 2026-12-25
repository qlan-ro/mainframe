import { useCliModel } from '@/lib/use-cli-model';
import { modelChoices, selectedModel, withCliModel } from '@/lib/cli-model';
import { useEffect, useState } from 'react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { getConfigConflicts } from '../../../../lib/api/settings';
import { SessionModeRadio } from './SessionModeRadio';
import { ConfigConflictsWarning } from './ConfigConflictsWarning';
import { ModelDropdown } from './ModelDropdown';
import { ProviderTuningDefaults } from './ProviderTuningDefaults';
import { CodexTuningDefaults } from './CodexTuningDefaults';
import { CliProxyStatus } from './CliProxyStatus';
import { ExecutablePathField } from './ExecutablePathField';
import { ProviderToggles } from './ProviderToggles';
import { useProviderConfig } from './use-provider-config';

interface ProviderConfigFormProps {
  port: number;
  adapterId: string;
  label: string;
  adapter: AdapterInfo;
}

function buildModelOptions(adapter: AdapterInfo, selectedId?: string) {
  return [
    { id: 'default', label: adapter.models.find((m) => m.id === 'default')?.label ?? 'Use CLI setting' },
    ...modelChoices(adapter, selectedId)
      .filter((m) => m.id !== 'default')
      .map((m) => ({
        id: m.id,
        label: m.label,
        description: m.description,
      })),
  ];
}

/** Mount it keyed by adapter: its error lines and drafts belong to one provider. */
export function ProviderConfigForm({ port, adapterId, label, adapter: catalog }: ProviderConfigFormProps) {
  const { config, errors, update } = useProviderConfig(port, adapterId);
  const cliModel = useCliModel(port, adapterId, undefined, undefined, undefined, config.executablePath ?? '');
  const adapter = withCliModel(catalog, cliModel);
  const conflicts = useConfigConflicts(port, adapterId);
  const defaultModel = selectedModel(adapter, config.defaultModel);
  const field = { adapterId, config, errors, onChange: update };

  return (
    <div data-testid={`settings-pane-provider-${adapterId}`} className="flex flex-col gap-4">
      <ExecutablePathField
        adapterId={adapterId}
        label={label}
        saved={config.executablePath ?? ''}
        error={errors.executablePath}
        onCommit={(executablePath) => update({ executablePath })}
      />
      <ConfigConflictsWarning conflicts={conflicts} />
      <ProviderToggles adapterId={adapterId} adapter={adapter} config={config} errors={errors} update={update} />
      <ModelDropdown
        adapterId={adapterId}
        value={config.defaultModel ?? 'default'}
        options={buildModelOptions(adapter, config.defaultModel)}
        error={errors.defaultModel}
        onChange={(v) => update({ defaultModel: v === 'default' ? '' : v })}
      />
      {defaultModel && <ProviderTuningDefaults {...field} model={defaultModel} />}
      {adapterId === 'codex' && <CodexTuningDefaults {...field} model={defaultModel ?? undefined} />}
      <SessionModeRadio {...field} adapter={adapter} />
      {adapterId === 'claude' && <CliProxyStatus {...field} models={adapter.models} />}
    </div>
  );
}

function useConfigConflicts(port: number, adapterId: string): string[] {
  const [conflicts, setConflicts] = useState<string[]>([]);
  useEffect(() => {
    getConfigConflicts(port, adapterId)
      .then(setConflicts)
      .catch((err: unknown) => console.warn('[settings/ProviderConfigForm] conflicts fetch failed', err));
  }, [port, adapterId]);
  return conflicts;
}
