/**
 * TitleBarButton — the title bar's plain icon button. With `on` it is a toggle:
 * no outlined track, just a soft fill and ink icon while lit (W3), so two lit
 * toggles side by side read as two toggles rather than an odd double selection.
 */
import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import type { ShortcutId } from '@/features/shortcuts/registry';
import { cn } from '@/lib/utils';

interface TitleBarButtonProps extends Omit<ComponentProps<typeof Button>, 'variant'> {
  testId: string;
  /** Accessible name: an icon-only control has no other. */
  label: string;
  /** Tooltip text, when it says more than the name (the next state). */
  hint?: string;
  /** Its key shows in the tooltip, and on the button while ⌘ is held. */
  shortcut?: ShortcutId;
  /** 'top' at the window's lower edge, where the key would be cut off. */
  side?: ComponentProps<typeof Hint>['side'];
  /** Pressed state; leave out for a button that is not a toggle. */
  on?: boolean;
}

export function TitleBarButton({
  testId,
  label,
  hint,
  shortcut,
  side,
  on,
  size = 'icon',
  className,
  ...props
}: TitleBarButtonProps) {
  return (
    <Hint label={hint ?? label} shortcut={shortcut} side={side}>
      <Button
        data-testid={testId}
        aria-label={label}
        aria-pressed={on}
        variant="ghost"
        size={size}
        className={cn(
          'text-muted-foreground hover:bg-sidebar-accent hover:text-foreground dark:hover:bg-sidebar-accent',
          on && 'bg-chrome-chip text-foreground hover:bg-chrome-chip dark:hover:bg-chrome-chip',
          className,
        )}
        {...props}
      />
    </Hint>
  );
}
