import { StateIcon, StateWord } from '../shared/StateWord';
import { useNow } from '@/lib/use-now';
import { formatCompactTime } from './compact-time';
import type { SessionCustom } from './view-model/chat-to-thread-custom';

interface Props {
  text?: string;
  waitingReason?: SessionCustom['waitingReason'];
  detail?: boolean;
  updatedAt: number;
}

export function WaitingSession({ waitingReason, text, detail = false, updatedAt }: Props) {
  const now = useNow();
  if (!detail) return <StateIcon state={waitingReason ?? 'needs-you'} />;
  const label = waitingReason ? <StateWord state={waitingReason} /> : <span className="text-warning">Needs you</span>;
  return (
    <div className="text-meta text-muted-foreground">
      {label} · {formatCompactTime(updatedAt, now)}
      {text && <p className="line-clamp-2 break-words text-popover-foreground">{text}</p>}
    </div>
  );
}
