import { WaitingSession } from './WaitingSession';
import { useNow } from '@/lib/use-now';
import { formatCompactTime } from './compact-time';
import type { SessionCustom } from './view-model/chat-to-thread-custom';
import { sessionStatus } from './view-model/session-status';

interface Props {
  id: string;
  custom: SessionCustom;
  unread: boolean;
  outcome?: { failed: boolean; preview?: string };
}

export function SessionActivity({ id, custom, unread, outcome }: Props) {
  const now = useNow();
  const status = sessionStatus(custom);
  if (status === 'needs-you') return <WaitingSession id={id} detail updatedAt={custom.updatedAt} />;
  const label = status === 'running' ? 'Working' : outcome?.failed ? 'Failed' : unread ? 'Unread' : 'Last active';
  return (
    <div className="text-meta text-muted-foreground">
      {label} · {formatCompactTime(custom.updatedAt, now)}
      {status === 'idle' && outcome?.preview && (
        <p className="line-clamp-2 break-words text-popover-foreground">{outcome.preview}</p>
      )}
    </div>
  );
}
