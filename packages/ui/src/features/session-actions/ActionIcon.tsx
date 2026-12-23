import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';

interface ActionIconProps {
  label: string;
  /** Why it can't run. It keeps its place and focus, and its tooltip says so. */
  reason?: string;
  /** Extra words for the tooltip of an action that can run. */
  hint?: string;
  lit?: boolean;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}

/** One title bar action. */
export function ActionIcon({ label, reason, hint, lit = false, testId, onClick, children }: ActionIconProps) {
  const more = reason ?? hint;
  return (
    <Hint label={more ?? label}>
      <Button
        variant="ghost"
        size="icon-sm"
        data-testid={testId}
        data-lit={lit || undefined}
        aria-label={more ? `${label.replace(/…$/, '')}. ${more}` : label}
        aria-disabled={reason ? true : undefined}
        data-no-drag
        onClick={reason ? undefined : onClick}
        className={cn(
          'hover:bg-sidebar-accent',
          lit ? 'text-accent-ink hover:text-accent-ink' : 'text-muted-foreground',
          reason && 'opacity-50 hover:bg-transparent hover:text-muted-foreground active:translate-y-0!',
        )}
      >
        {children}
      </Button>
    </Hint>
  );
}
