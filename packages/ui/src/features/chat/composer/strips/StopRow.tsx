/** One row above the message box that says what is wrong, and the buttons that help. */
import { useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { STRIP_ACTION, STRIP_ROW } from './strip-chrome';

/** One request at a time; a refused one says why. */
export function useStopRequest() {
  const [busy, setBusy] = useState(false);
  const run = (request: Promise<void>, failure: string) => {
    setBusy(true);
    void request
      .catch((error: unknown) => mfToast.error(failure, { description: errorMessage(error) }))
      .finally(() => setBusy(false));
  };
  return { busy, run };
}

interface StopActionProps {
  testId: string;
  busy: boolean;
  onClick: () => void;
  main?: boolean;
  children: ReactNode;
}

export function StopAction({ testId, busy, onClick, main, children }: StopActionProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-testid={testId}
      aria-disabled={busy}
      onClick={busy ? undefined : onClick}
      className={cn(STRIP_ACTION, 'aria-disabled:opacity-50', main ? 'text-accent-ink' : 'text-foreground')}
    >
      {children}
    </Button>
  );
}

interface StopRowProps {
  testId: string;
  icon: LucideIcon;
  line: string;
  warning?: boolean;
  children?: ReactNode;
}

export function StopRow({ testId, icon: Icon, line, warning, children }: StopRowProps) {
  return (
    <div role="listitem" data-testid={testId} className={cn(STRIP_ROW, 'col-span-full flex flex-wrap gap-x-2')}>
      <Icon aria-hidden className={cn('size-4 shrink-0', warning ? 'text-warning' : 'text-muted-foreground')} />
      <span role="status" className="min-w-40 flex-1 py-1 text-foreground">
        {line}
      </span>
      <span className="ml-auto flex flex-wrap items-center justify-end">{children}</span>
    </div>
  );
}
