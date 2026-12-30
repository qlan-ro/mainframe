import type { ComponentProps } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Adds one more thing to the list above it: a plus and quiet words. */
export function AddButton({ children, className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      className={cn('self-start px-0 font-normal text-muted-foreground has-data-[icon=inline-start]:pl-0', className)}
      {...props}
    >
      <Plus data-icon="inline-start" className="size-4" aria-hidden />
      {children}
    </Button>
  );
}
