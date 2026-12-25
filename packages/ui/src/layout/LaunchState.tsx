import { LoaderCircle, Play } from 'lucide-react';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { isLaunchStatusLive } from '@/features/run/derive-launch-control';
import { cn } from '@/lib/utils';

export function LaunchState({ status, className }: { status?: LaunchProcessStatus; className?: string }) {
  if (isLaunchStatusLive(status))
    return (
      <span className={cn('flex items-center gap-1 text-xs text-live', className)}>
        <LoaderCircle aria-hidden className="size-3 animate-spin" />
        {status}
      </span>
    );
  return (
    <>
      {status === 'failed' && <span className="text-xs text-fail">Failed</span>}
      <Play
        aria-hidden
        className="size-3 opacity-0 group-hover/launch:opacity-100 group-focus-visible/launch:opacity-100 group-data-highlighted/launch:opacity-100"
      />
    </>
  );
}
