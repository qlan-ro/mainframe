import type { AdapterInfo, ProviderConfig, ProviderConfigUpdate } from '@qlan-ro/mainframe-types';
import { Checkbox } from '@/components/ui/checkbox';
import { SaveError } from '../shared/SaveError';
import type { ProviderSaveErrors } from './use-provider-config';

export function ProviderToggles({
  adapterId,
  adapter,
  config,
  errors,
  update,
}: {
  adapterId: string;
  adapter: AdapterInfo;
  config: ProviderConfig;
  errors: ProviderSaveErrors;
  update: (partial: ProviderConfigUpdate) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-start gap-2.5 px-3 py-2 rounded-md cursor-pointer hover:bg-accent transition-colors">
        <Checkbox
          data-testid={`settings-${adapterId}-system-prompt-toggle`}
          checked={config.systemPrompt === 'enabled'}
          onCheckedChange={(checked) => update({ systemPrompt: checked ? 'enabled' : '' })}
          className="mt-0.5 shrink-0"
        />
        <div className="flex-1">
          <span className="text-sm text-foreground">Enforce AskUserQuestion for agent questions</span>
          <p className="text-xs text-muted-foreground">
            Instructs the agent to use the interactive AskUserQuestion tool instead of asking in plain text.
          </p>
        </div>
      </label>
      <SaveError message={errors.systemPrompt} />

      {adapter.capabilities.planMode && (
        <label className="flex items-start gap-2.5 px-3 py-2 rounded-md cursor-pointer hover:bg-accent transition-colors">
          <Checkbox
            data-testid={`settings-${adapterId}-plan-mode-toggle`}
            checked={config.defaultPlanMode === 'true'}
            onCheckedChange={(checked) => update({ defaultPlanMode: checked ? 'true' : 'false' })}
            className="mt-0.5 shrink-0"
          />
          <div className="flex-1">
            <span className="text-sm text-foreground">Start in Plan Mode</span>
            <p className="text-xs text-muted-foreground">
              New chats begin with plan mode enabled. You can toggle it off mid-session.
            </p>
          </div>
        </label>
      )}
      <SaveError message={errors.defaultPlanMode} />
    </div>
  );
}
