import { FadeLabel } from '@/components/ui/fade-label';
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  TUNABLE_FEATURES,
  type AdapterInfo,
  type ProviderConfig,
  type ProviderConfigUpdate,
  type Chat,
} from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { ModelPicker } from '@/features/chat/composer/config-toolbar/model-picker/ModelPicker';
import { PickerPopover } from '@/features/chat/composer/config-toolbar/model-picker/PickerPopover';
import { selectedModel } from '@/lib/cli-model';
import { EFFORT_META } from '@/lib/model-tuning';
import { SettingRow } from '../shared/SettingRow';
import type { ProviderSaveErrors } from './use-provider-config';

function preview(adapterId: string, config: ProviderConfig): Chat {
  return {
    id: 'settings-' + adapterId,
    adapterId,
    projectId: '',
    status: 'active',
    temporary: false,
    noProject: true,
    createdAt: '',
    updatedAt: '',
    totalCost: 0,
    totalTokensInput: 0,
    totalTokensOutput: 0,
    lastContextTokensInput: 0,
    model: config.defaultModel,
    effort: config.defaultEffort,
  };
}

type Props = {
  adapter: AdapterInfo;
  config: ProviderConfig;
  errors: ProviderSaveErrors;
  onChange: (patch: ProviderConfigUpdate) => void;
};
export function ProviderModel({ adapter, config, errors, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const model = selectedModel(adapter, config.defaultModel);
  const error =
    errors.defaultModel ??
    errors.defaultEffort ??
    errors.defaultFast ??
    errors.defaultUltracode ??
    errors.defaultAdaptiveThinking;
  return (
    <SettingRow label="Model and effort" description="Used for new sessions with this provider." error={error}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="max-w-full min-w-48 justify-between font-normal"
            data-testid={'settings-' + adapter.id + '-model-dropdown-trigger'}
          >
            <FadeLabel>
              {model?.label ?? `Use ${adapter.name}’s setting`}{' '}
              {config.defaultEffort && (
                <span className="text-muted-foreground">{EFFORT_META[config.defaultEffort].label}</span>
              )}
            </FadeLabel>
            <ChevronDown aria-hidden className="text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PickerPopover align="end" aria-label="Model and effort" onOpenAutoFocus={(event) => event.preventDefault()}>
          {open && (
            <ProviderPicker adapter={adapter} config={config} onChange={onChange} close={() => setOpen(false)} />
          )}
        </PickerPopover>
      </Popover>
    </SettingRow>
  );
}

function ProviderPicker({ adapter, config, onChange, close }: Omit<Props, 'errors'> & { close: () => void }) {
  const model = selectedModel(adapter, config.defaultModel);
  return (
    <ModelPicker
      chat={preview(adapter.id, config)}
      adapter={adapter}
      adapters={[adapter]}
      model={model}
      locked={false}
      draftMode
      hideProviderSwitch
      providerDefaults={{ ...config, defaultEffort: undefined }}
      note={() => 'For new sessions.'}
      setAdapter={async () => {}}
      onClose={close}
      setModel={(id, options) =>
        onChange({
          defaultModel: id === 'default' ? '' : id,
          ...(options?.effort ? { defaultEffort: options.effort } : {}),
        })
      }
      setEffort={(level) => onChange({ defaultEffort: level ?? '' })}
      setFeature={(key, on) => {
        const entry = TUNABLE_FEATURES.find((item) => item.key === key);
        if (entry) onChange({ [entry.providerDefault]: on ? 'true' : 'false' });
      }}
    />
  );
}
