import { PERMISSION_MODES } from '@/features/chat/composer/config-toolbar/permission-modes';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { SaveError } from '../shared/SaveError';
import type { ProviderSaveErrors } from './use-provider-config';
import type { AdapterInfo, ProviderConfig, ProviderConfigUpdate } from '@qlan-ro/mainframe-types';

/** The indicator dot is hard-coded `fill-primary` in the primitive, so a tinted
 *  ring needs the matching fill override or the two inks disagree. */
const CAUTION_ITEM = 'border-warning-border text-warning [&_svg]:fill-warning';

interface SessionModeRadioProps {
  adapterId: string;
  adapter: AdapterInfo;
  config: ProviderConfig;
  errors: ProviderSaveErrors;
  onChange: (patch: ProviderConfigUpdate) => void;
}

/** Radio group for the provider's default session mode.
 *  Auto is offered only for adapters advertising the `autoMode` capability. */
export function SessionModeRadio({ adapterId, adapter, config, errors, onChange }: SessionModeRadioProps) {
  const modes = PERMISSION_MODES.filter((m) => m.id !== 'auto' || adapter.capabilities.autoMode === true);
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs font-medium text-muted-foreground">Default session mode</Label>
      <RadioGroup
        value={config.defaultMode ?? 'default'}
        onValueChange={(v) => onChange({ defaultMode: v as NonNullable<ProviderConfig['defaultMode']> })}
        className="gap-1"
      >
        {modes.map((mode) => (
          <label
            key={mode.id}
            className="flex items-start gap-2.5 px-3 py-2 rounded-md cursor-pointer hover:bg-accent transition-colors"
          >
            <RadioGroupItem
              data-testid={`settings-${adapterId}-mode-option-${mode.id}`}
              value={mode.id}
              className={`mt-0.5 ${mode.tone ? CAUTION_ITEM : ''}`}
            />
            <div className="flex-1">
              <span className={`text-sm ${mode.tone ? 'text-warning' : 'text-foreground'}`}>{mode.label}</span>
              <p className="text-xs text-muted-foreground">{mode.description}</p>
            </div>
          </label>
        ))}
      </RadioGroup>
      <SaveError message={errors.defaultMode} />
    </div>
  );
}
