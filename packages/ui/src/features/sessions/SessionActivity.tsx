import { WaitingSession } from './WaitingSession';
import { useNow } from '@/lib/use-now';
import { formatCompactTime } from './compact-time';
import type { SessionCustom } from './view-model/chat-to-thread-custom';
import { sessionStatus } from './view-model/session-status';

interface Props {
  custom: SessionCustom;
  unread: boolean;
}

export function SessionActivity({ custom, unread }: Props) {
  const now = useNow();
  const status = sessionStatus(custom);
  if (status === 'needs-you')
    return (
      <WaitingSession
        waitingReason={custom.waitingReason}
        text={custom.waitingText}
        detail
        updatedAt={custom.updatedAt}
      />
    );
  const label = status === 'running' ? 'Working' : custom.failedAt ? 'Failed' : unread ? 'Unread' : 'Last active';
  return (
    <div className="text-meta text-muted-foreground">
      {label} · {formatCompactTime(custom.updatedAt, now)}
      {status === 'idle' && !custom.failedAt && custom.lastAnswer && (
        <p className="line-clamp-2 break-words text-popover-foreground">{custom.lastAnswer}</p>
      )}
    </div>
  );
}
