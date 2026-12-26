/**
 * ActionIconButton — the ghost icon button with a tooltip that every message
 * action bar uses (assistant Copy/More/Fork).
 * With `disabledReason` the tooltip carries the reason instead.
 */
import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';

type ActionIconButtonProps = Omit<ComponentProps<typeof Button>, 'variant' | 'size'> & {
  tooltip: string;
};

export const ActionIconButton = ({ tooltip, children, className, ...rest }: ActionIconButtonProps) => (
  <Hint label={tooltip} side="bottom">
    <Button variant="ghost" size="icon-xs" className={cn('text-muted-foreground', className)} {...rest}>
      {children}
    </Button>
  </Hint>
);
