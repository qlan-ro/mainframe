import type { AdapterModel, ProviderConfig, ProviderConfigUpdate } from '@qlan-ro/mainframe-types';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SaveError } from '../shared/SaveError';
import type { ProviderSaveErrors } from './use-provider-config';

const SUMMARY_OPTIONS = ['auto', 'concise', 'detailed', 'none'] as const;
const PERSONALITY_OPTIONS = ['none', 'friendly', 'pragmatic'] as const;
const INHERIT = '__inherit__';

function SelectField({
  testId,
  value,
  options,
  onChange,
}: {
  testId: string;
  value: string | undefined;
  options: readonly string[];
  onChange: (v: string) => void;
}) {
  return (
    <Select value={value ?? INHERIT} onValueChange={(v) => onChange(v === INHERIT ? '' : v)}>
      <SelectTrigger size="sm" className="w-full" data-testid={testId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={INHERIT} data-testid={`${testId}-option-inherit`}>
          Inherit
        </SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o} data-testid={`${testId}-option-${o}`}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface CodexTuningDefaultsProps {
  adapterId: string;
  /** May be undefined when the adapter's model list hasn't loaded — reasoning-summary
   *  (model-agnostic) still renders; personality is gated on the model's capability. */
  model?: AdapterModel;
  config: ProviderConfig;
  errors: ProviderSaveErrors;
  onChange: (partial: ProviderConfigUpdate) => void;
}

/** Codex-specific tuning: personality (model-gated) and reasoning summary (always). */
export function CodexTuningDefaults({ adapterId, model, config, errors, onChange }: CodexTuningDefaultsProps) {
  return (
    <div className="flex flex-col gap-3">
      {model?.supportsPersonality && (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Personality</span>
          <SelectField
            testId={`settings-${adapterId}-personality`}
            value={config.personality}
            options={PERSONALITY_OPTIONS}
            onChange={(v) => onChange({ personality: v as ProviderConfigUpdate['personality'] })}
          />
          <SaveError message={errors.personality} />
        </label>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">Reasoning summary</span>
        <SelectField
          testId={`settings-${adapterId}-reasoning-summary`}
          value={config.reasoningSummary}
          options={SUMMARY_OPTIONS}
          onChange={(v) => onChange({ reasoningSummary: v as ProviderConfigUpdate['reasoningSummary'] })}
        />
        <SaveError message={errors.reasoningSummary} />
      </label>
    </div>
  );
}
