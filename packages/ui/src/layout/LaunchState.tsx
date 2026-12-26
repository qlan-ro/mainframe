import { Play } from 'lucide-react';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { isLaunchStatusLive } from '@/features/run/derive-launch-control';
import { StateWord } from '@/features/shared/StateWord';
import { cn } from '@/lib/utils';

/** The end of a launch row: its state, which makes way for what a press does. */
export function LaunchState({ status, className }: { status?: LaunchProcessStatus; className?: string }) {
  if (isLaunchStatusLive(status))
    return (
      <span className={cn('flex items-center', className)}>
        <StateWord state="working" />
      </span>
    );
  return (
    <span className="relative flex min-w-3.5 items-center justify-end">
      {status === 'failed' && (
        <span className="group-hover/launch:opacity-0 group-focus-visible/launch:opacity-0 group-data-highlighted/launch:opacity-0">
          <StateWord state="failed" />
        </span>
      )}
      <Play
        aria-hidden
        className="absolute right-0 size-3 opacity-0 group-hover/launch:opacity-100 group-focus-visible/launch:opacity-100 group-data-highlighted/launch:opacity-100"
      />
    </span>
  );
}
