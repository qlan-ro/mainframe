import type { AdapterModel, ProviderConfig, ProviderConfigUpdate } from '@qlan-ro/mainframe-types';
import { PickerRow } from '../shared/PickerRow';
import type { ProviderSaveErrors } from './use-provider-config';

const INHERIT = 'inherit';
const SUMMARY_OPTIONS = [
  { id: INHERIT, label: 'Use CLI setting', description: 'Use the summary setting from the Codex CLI.' },
  { id: 'auto', label: 'Auto', description: 'Ask for the most detailed summary the model supports.' },
  { id: 'concise', label: 'Concise', description: 'Ask for a short summary of the model’s reasoning.' },
  { id: 'detailed', label: 'Detailed', description: 'Ask for a fuller account of how the model reached its answer.' },
  { id: 'none', label: 'None', description: 'Skip the reasoning summary.' },
] as const;
const PERSONALITY_OPTIONS = [
  { id: INHERIT, label: 'Use CLI setting', description: 'Use the personality setting from the Codex CLI.' },
  { id: 'none', label: 'None', description: 'Leave out the model’s personality instructions.' },
  {
    id: 'friendly',
    label: 'Friendly',
    description: 'Warm and helpful. Newer Codex versions use the model’s own tone instead.',
  },
  {
    id: 'pragmatic',
    label: 'Pragmatic',
    description: 'Short and direct. Newer Codex versions treat it like Friendly.',
  },
] as const;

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
          prefix={`settings-${adapterId}-personality`}
          options={PERSONALITY_OPTIONS}
          current={config.personality ?? INHERIT}
          error={errors.personality}
          onSelect={(value) => onChange({ personality: value === INHERIT ? '' : value })}
        />
      )}
      <PickerRow
        label="Reasoning summary"
        prefix={`settings-${adapterId}-reasoning-summary`}
        options={SUMMARY_OPTIONS}
        current={config.reasoningSummary ?? INHERIT}
        error={errors.reasoningSummary}
        onSelect={(value) => onChange({ reasoningSummary: value === INHERIT ? '' : value })}
      />
    </>
  );
}
