import type { ComponentProps } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Adds one more thing to the list above it. */
export function AddButton({ children, className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn('self-start border-dashed text-xs text-muted-foreground shadow-none', className)}
      {...props}
    >
      <Plus data-icon="inline-start" className="size-3" aria-hidden />
      {children}
    </Button>
  );
}
