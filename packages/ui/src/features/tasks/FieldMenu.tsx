import type { ReactNode } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface FieldMenuProps<T extends string> {
  label: string;
  testId: string;
  options: readonly T[];
  names: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  icon?: ReactNode;
  children?: ReactNode;
}

export function FieldMenu<T extends string>({
  label,
  testId,
  options,
  names,
  value,
  onChange,
  disabled,
  icon,
  children,
}: FieldMenuProps<T>) {
  return (
    <Select value={value} disabled={disabled} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger aria-label={label} data-testid={testId} size="sm">
        {icon}
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="w-max min-w-(--radix-select-trigger-width)">
        {options.map((option) => (
          <SelectItem data-testid={testId + '-' + option} key={option} value={option}>
            {names[option]}
          </SelectItem>
        ))}
        {children}
      </SelectContent>
    </Select>
  );
}
