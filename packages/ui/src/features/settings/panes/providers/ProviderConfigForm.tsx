import { useRowMatch } from '../../settings-search';
import type { useLocalSetup } from '@/features/provider-setup/use-local-setup';
import { ProgramRepair } from './ProgramRepair';
import { ProviderModel } from './ProviderModel';
import { ToggleRow } from '../shared/ToggleRow';
import { useCliModel } from '@/lib/use-cli-model';
import { selectedModel, withCliModel } from '@/lib/cli-model';
import { useEffect, useState, type Ref } from 'react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { getConfigConflicts } from '../../../../lib/api/settings';
import { ConfigConflictsWarning } from './ConfigConflictsWarning';
import { CodexTuningDefaults } from './CodexTuningDefaults';
import { CliProxyStatus } from './CliProxyStatus';
import { ExecutablePathField } from './ExecutablePathField';
import { useProviderConfig } from './use-provider-config';

interface ProviderConfigFormProps {
  port: number;
  editing: boolean;
  /** Opens the path field with the cursor in it. */
  choosePath: () => void;
  pathField?: Ref<HTMLInputElement>;
  local?: ReturnType<typeof useLocalSetup>;
  adapter: AdapterInfo;
}

/** Mount it keyed by adapter: its error lines and drafts belong to one provider. */
export function ProviderConfigForm(props: ProviderConfigFormProps) {
  const { port, adapter: catalog, editing, choosePath, pathField, local } = props;
  const { id: adapterId, name: label } = catalog;
  const { config, errors, update } = useProviderConfig(port, adapterId);
  const cliModel = useCliModel(port, adapterId, undefined, undefined, undefined, config.executablePath ?? '');
  const adapter = withCliModel(catalog, cliModel);
  const program = useRowMatch('Program', 'install sign in update path version');
  const defaultModel = selectedModel(adapter, config.defaultModel);

  const absent = adapter.installed === false && adapter.executableSource !== 'config';

  const field = { adapterId, config, errors, onChange: update };

  return (
    <div data-testid={`settings-pane-provider-${adapterId}`} className="flex flex-col">
      {program && (
        <ProgramRepair
          local={local}
          adapter={adapter}
          path={config.executablePath}
          reset={() => update({ executablePath: '' })}
          choose={choosePath}
        />
      )}
      {(editing || absent || errors.executablePath) && (
        <ExecutablePathField
          ref={pathField}
          adapterId={adapterId}
          label={label}
          absent={absent}
          saved={config.executablePath ?? ''}
          error={errors.executablePath}
          onCommit={(executablePath) => update({ executablePath })}
        />
      )}
      {program && <Conflicts port={port} adapterId={adapterId} />}
      {adapter.installed !== false && (
        <>
          {adapterId === 'claude' && (
            <ToggleRow
              label="Ask with choices"
              description="The agent asks with answers you can click, not in plain text."
              checked={config.systemPrompt === 'enabled'}
              testId="settings-claude-system-prompt-toggle"
              error={errors.systemPrompt}
              onChange={(on) => update({ systemPrompt: on ? 'enabled' : '' })}
            />
          )}
          <ProviderModel adapter={adapter} {...field} />
          {adapterId === 'codex' && <CodexTuningDefaults {...field} model={defaultModel ?? undefined} />}
          {adapterId === 'claude' && <CliProxyStatus {...field} models={adapter.models} />}
        </>
      )}
    </div>
  );
}

function Conflicts({ port, adapterId }: { port: number; adapterId: string }) {
  const [conflicts, setConflicts] = useState<string[]>([]);
  useEffect(() => {
    getConfigConflicts(port, adapterId)
      .then(setConflicts)
      .catch((err: unknown) => console.warn('[settings/ProviderConfigForm] conflicts fetch failed', err));
  }, [port, adapterId]);
  return <ConfigConflictsWarning conflicts={conflicts} />;
}
