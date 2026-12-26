import type { ReactNode } from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string> {
  id: T;
  label?: string;
  icon?: ReactNode;
  disabled?: boolean;
  testId?: string;
}

interface SegmentedProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  /** Null while nothing is chosen. */
  value: T | null;
  /** Called only when the choice changes. */
  onChange: (next: T) => void;
  label?: string;
  describedBy?: string;
  /** `sm` fits a header or a card; the default is for forms and settings. */
  size?: 'sm' | 'default';
  disabled?: boolean;
  className?: string;
  testId?: string;
}

/** One choice of a few: the chosen option is a raised pill on a grey track. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  describedBy,
  size = 'default',
  disabled,
  className,
  testId,
}: SegmentedProps<T>) {
  return (
    <ToggleGroup
      type="single"
      variant="segmented"
      aria-label={label}
      aria-describedby={describedBy}
      data-testid={testId}
      value={value ?? ''}
      disabled={disabled}
      onValueChange={(next) => {
        // Pressing the chosen option again reports ''.
        if (next) onChange(next as T);
      }}
      className={cn('shrink-0', size === 'sm' ? 'h-6' : 'h-7', className)}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.id}
          value={option.id}
          disabled={option.disabled}
          data-testid={option.testId}
          className={cn(
            'h-full min-w-0',
            size === 'sm' ? "gap-1 px-2 text-xs [&_svg:not([class*='size-'])]:size-3" : 'gap-1.5 px-2.5',
          )}
        >
          {option.icon}
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
