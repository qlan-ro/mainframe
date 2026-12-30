import type { ReactNode } from 'react';
import { TriangleAlertIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface WarningProps {
  testId: string;
  title: ReactNode;
  /** A plain note on a page, for what nobody has to decide right now. */
  quiet?: boolean;
  children: ReactNode;
}

export function Warning({ testId, title, quiet = false, children }: WarningProps) {
  return (
    <div
      className={cn(
        'flex gap-2.5 text-sm',
        !quiet && 'rounded-lg border border-warning-border bg-warning-surface px-3 py-2.5',
      )}
      data-testid={testId}
    >
      <TriangleAlertIcon
        aria-hidden
        className={cn('size-4 shrink-0', quiet ? 'text-muted-foreground' : 'mt-0.5 text-warning')}
      />
      <div className="grid min-w-0 gap-0.5">
        <p className={cn('font-medium', quiet ? 'text-foreground' : 'text-warning')}>{title}</p>
        <div className={quiet ? 'text-muted-foreground' : 'text-ink-secondary'}>{children}</div>
      </div>
    </div>
  );
}
