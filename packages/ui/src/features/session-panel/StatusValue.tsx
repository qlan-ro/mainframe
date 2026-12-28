import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ActivityStatus } from './activity-status';
import { ActivitySpinner } from './ActivitySpinner';

const TONE: Record<ActivityStatus['tone'], string | undefined> = {
  running: undefined,
  'needs-you': 'font-medium text-warning',
  failed: 'text-fail',
  plain: undefined,
};

export function StatusValue({
  status,
  done,
  className,
}: {
  status: ActivityStatus;
  done: boolean;
  className?: string;
}) {
  return (
    <span className={cn('flex items-center gap-1', className)}>
      {status.tone === 'running' && <ActivitySpinner />}
      {done && <Check aria-hidden className="size-3 text-success" />}
      <span className={TONE[status.tone]}>{status.text}</span>
    </span>
  );
}
