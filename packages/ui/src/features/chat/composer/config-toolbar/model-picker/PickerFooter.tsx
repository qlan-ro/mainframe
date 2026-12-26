import { Hint } from '@/components/ui/hint';
import { Switch } from '@/components/ui/switch';
import { TUNABLE_FEATURES, type AdapterModel, type FeatureKey } from '@qlan-ro/mainframe-types';
import { effectiveFeature, FEATURE_LABELS } from '@/lib/model-tuning';
import type { ModelPickerProps } from './picker-props';
const SHORT: Record<FeatureKey, string> = { fast: 'Fast', ultracode: 'Ultracode', adaptiveThinking: 'Adaptive' };

interface PickerFooterProps {
  props: ModelPickerProps;
  model: AdapterModel;
  /** The provider's models, for which options to offer at all. */
  catalog: AdapterModel[];
  busy: boolean;
}
export function PickerFooter({ props, model, catalog, busy }: PickerFooterProps) {
  const offered = TUNABLE_FEATURES.filter((f) => [model, ...catalog].some((m) => m[f.capability]));
  if (!offered.length) return null;
  return (
    <div
      data-testid="composer-model-footer"
      className="flex flex-wrap items-center justify-between gap-2 border-t border-picker-hair px-3 py-2"
    >
      {offered.map((f) => {
        const able = model[f.capability] === true;
        const on = able && effectiveFeature(props.chat, props.providerDefaults, f.key);
        const { label, desc } = FEATURE_LABELS[f.key];
        return (
          <Hint key={f.key} label={able ? desc : `${model.label} has no ${label}`} side="top">
            <label className="flex items-center gap-1.5 text-xs text-picker-ink">
              {SHORT[f.key]}
              <Switch
                disabled={!able || busy}
                checked={on}
                data-testid={`composer-model-${model.id}-feature-${f.key}`}
                onCheckedChange={(value) => props.setFeature(f.key, value)}
              />
            </label>
          </Hint>
        );
      })}
    </div>
  );
}
