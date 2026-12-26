import { Play } from 'lucide-react';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { isLaunchStatusLive } from '@/features/run/derive-launch-control';
import { StateWord } from '@/features/shared/StateWord';
import { cn } from '@/lib/utils';

/** The end of a launch row: its state, and on hover what a press does. */
export function LaunchState({ status, className }: { status?: LaunchProcessStatus; className?: string }) {
  if (isLaunchStatusLive(status))
    return (
      <span className={cn('flex items-center', className)}>
        <StateWord state="working" />
      </span>
    );
  return (
    <span className="flex min-w-3.5 items-center justify-end gap-1.5">
      {status === 'failed' && <StateWord state="failed" />}
      <Play
        aria-hidden
        className="hidden size-3 fill-current text-primary group-hover/launch:block group-focus-visible/launch:block group-data-highlighted/launch:block"
      />
    </span>
  );
}
