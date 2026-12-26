import * as React from 'react';
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import { CircleIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

function RadioGroup({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root data-slot="radio-group" className={cn('grid gap-3', className)} {...props} />;
}

function RadioGroupItem({ className, ...props }: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-item"
      className={cn(
        'border-muted-foreground/75 text-accent-ink focus-visible:focus-line aria-invalid:ring-fail/20 dark:aria-invalid:ring-fail/40 aria-invalid:border-fail dark:bg-input/30 aspect-square size-4 shrink-0 rounded-full border shadow-xs transition-[color,box-shadow] outline-none disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <RadioGroupPrimitive.Indicator
        data-slot="radio-group-indicator"
        className="relative flex items-center justify-center"
      >
        <CircleIcon className="fill-primary absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2" />
      </RadioGroupPrimitive.Indicator>
    </RadioGroupPrimitive.Item>
  );
}

export { RadioGroup, RadioGroupItem };

interface Choice {
  id: string;
  label: string;
  description: string;
  testId?: string;
  disabled?: boolean;
}

export function ChoiceList({
  label,
  options,
  ...props
}: React.ComponentProps<typeof RadioGroup> & {
  label: string;
  options: readonly Choice[];
}) {
  const prefix = React.useId();
  return (
    <RadioGroup aria-label={label} {...props}>
      {options.map(({ id, label, description, testId, disabled }, index) => {
        const name = prefix + index;
        return (
          <label key={id} className="flex items-start gap-2">
            <RadioGroupItem
              value={id}
              disabled={disabled}
              data-testid={testId}
              className="mt-0.5"
              aria-labelledby={name}
              aria-describedby={name + '-detail'}
            />
            <span className="min-w-0 wrap-anywhere">
              <span id={name} className="block text-control font-medium">
                {label}
              </span>
              <span id={name + '-detail'} className="block text-xs text-muted-foreground">
                {description}
              </span>
            </span>
          </label>
        );
      })}
    </RadioGroup>
  );
}
