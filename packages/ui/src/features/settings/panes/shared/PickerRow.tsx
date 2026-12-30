import { useId } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SettingRow } from './SettingRow';

interface PickerRowProps<T extends string> {
  label: string;
  description?: string;
  /** Shown in place of the chosen option's description. */
  line?: string;
  options: readonly { id: T; label: string; description?: string }[];
  current: T;
  prefix: string;
  disabled?: boolean;
  error?: string | null;
  onSelect: (id: T) => void;
}

export function PickerRow<T extends string>(props: PickerRowProps<T>) {
  const { label, description, line, options, current, prefix, disabled, error, onSelect } = props;
  const id = useId();
  const selected = options.find((item) => item.id === current);
  return (
    <SettingRow
      label={label}
      description={line ?? selected?.description ?? description}
      descriptionId={id}
      keywords={[description, ...options.flatMap((item) => [item.label, item.description])].join(' ')}
      error={error}
      kept={`still “${selected?.label ?? current}”`}
    >
      <Select
        value={current}
        disabled={disabled}
        onValueChange={(value) => {
          const option = options.find((item) => item.id === value);
          if (option) onSelect(option.id);
        }}
      >
        <SelectTrigger
          size="sm"
          aria-label={label}
          aria-describedby={id}
          data-testid={prefix + '-group'}
          className="max-w-full min-w-48"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          align="end"
          className={
            options.some((item) => item.description) ? 'w-80 max-w-(--radix-select-content-available-width)' : undefined
          }
        >
          {options.map((item) => (
            <SelectItem
              key={item.id}
              value={item.id}
              description={item.description}
              data-testid={prefix + '-' + item.id}
            >
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingRow>
  );
}
