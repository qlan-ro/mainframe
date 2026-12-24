import { useId } from 'react';
import { Segmented } from '@/components/ui/segmented';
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
      <Segmented
        label={label}
        describedBy={description ? descriptionId : undefined}
        testId={`${prefix}-group`}
        options={options.map((option) => ({ ...option, testId: `${prefix}-${option.id}` }))}
        value={current}
        disabled={disabled}
        onChange={onSelect}
      />
    </SettingRow>
  );
}
