import { StateWord } from '../shared/StateWord';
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
  const failed = status === 'idle' && custom.failedAt;
  const label = status === 'running' ? 'Working' : unread ? 'Unread' : 'Last active';
  const said = failed ? custom.failureReason : status === 'idle' && custom.lastAnswer;
  return (
    <div className="text-meta text-muted-foreground">
      {failed ? <StateWord state="failed" /> : label} ·{' '}
      {formatCompactTime(failed ? Date.parse(failed) : custom.updatedAt, now)}
      {said && <p className="line-clamp-2 break-words text-popover-foreground">{said}</p>}
    </div>
  );
}
