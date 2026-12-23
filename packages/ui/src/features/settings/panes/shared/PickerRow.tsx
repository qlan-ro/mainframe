import { useId } from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SettingRow } from './SettingRow';

interface PickerRowProps<T extends string> {
  label: string;
  description?: string;
  options: { id: T; label: string }[];
  current: T;
  prefix: string;
  disabled?: boolean;
  error?: string | null;
  onSelect: (id: T) => void;
}

export function PickerRow<T extends string>({
  label,
  description,
  options,
  current,
  prefix,
  disabled,
  error,
  onSelect,
}: PickerRowProps<T>) {
  const descriptionId = useId();
  return (
    <SettingRow label={label} description={description} descriptionId={descriptionId} error={error}>
      <ToggleGroup
        type="single"
        aria-label={label}
        aria-describedby={description ? descriptionId : undefined}
        data-testid={`${prefix}-group`}
        variant="outline"
        size="sm"
        value={current}
        disabled={disabled}
        onValueChange={(v) => {
          // Pressing the selected option again reports ''.
          if (v) onSelect(v as T);
        }}
      >
        {options.map((opt) => (
          <ToggleGroupItem key={opt.id} value={opt.id} data-testid={`${prefix}-${opt.id}`} className="flex-none px-3">
            {opt.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </SettingRow>
  );
}
