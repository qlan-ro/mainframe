import * as React from 'react';
import { Checkbox as CheckboxPrimitive } from 'radix-ui';
import { CheckIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'peer size-4 shrink-0 rounded-[4px] border border-muted-foreground/75 shadow-xs transition-shadow outline-none focus-visible:focus-line disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-fail aria-invalid:ring-fail/20 data-[state=checked]:border-primary data-[state=checked]:bg-accent-fill data-[state=checked]:text-primary-foreground dark:bg-input/30 dark:aria-invalid:ring-fail/40 dark:data-[state=checked]:bg-accent-fill',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current transition-none"
      >
        <CheckIcon className="size-3.5" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
