import type { AdapterModel, ProviderConfig, ProviderConfigUpdate } from '@qlan-ro/mainframe-types';
import { PickerRow } from '../shared/PickerRow';
import type { ProviderSaveErrors } from './use-provider-config';

const SUMMARY_OPTIONS = ['auto', 'concise', 'detailed', 'none'] as const;
const PERSONALITY_OPTIONS = ['none', 'friendly', 'pragmatic'] as const;
const INHERIT = 'inherit';

const choices = <T extends string>(values: readonly T[]) => [
  { id: INHERIT, label: 'Use CLI setting' } as const,
  ...values.map((id) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1) })),
];

interface CodexTuningDefaultsProps {
  adapterId: string;
  /** Absent until the model list has loaded. Only some models have a personality. */
  model?: AdapterModel;
  config: ProviderConfig;
  errors: ProviderSaveErrors;
  onChange: (partial: ProviderConfigUpdate) => void;
}

export function CodexTuningDefaults({ adapterId, model, config, errors, onChange }: CodexTuningDefaultsProps) {
  return (
    <>
      {model?.supportsPersonality && (
        <PickerRow
          label="Personality"
          description="The tone Codex answers in."
          prefix={`settings-${adapterId}-personality`}
          options={choices(PERSONALITY_OPTIONS)}
          current={config.personality ?? INHERIT}
          error={errors.personality}
          onSelect={(value) => onChange({ personality: value === INHERIT ? '' : value })}
        />
      )}
      <PickerRow
        label="Reasoning summary"
        description="How much of its reasoning Codex shows in the chat."
        prefix={`settings-${adapterId}-reasoning-summary`}
        options={choices(SUMMARY_OPTIONS)}
        current={config.reasoningSummary ?? INHERIT}
        error={errors.reasoningSummary}
        onSelect={(value) => onChange({ reasoningSummary: value === INHERIT ? '' : value })}
      />
    </>
  );
}
