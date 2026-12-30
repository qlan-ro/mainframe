/** A chat its provider's usage limit stopped: when it goes on, and what to do instead of waiting. */
import {
  agentWithRoom,
  limitLine,
  limitStop,
  providerName,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import { ClockIcon } from 'lucide-react';
import { continueChat, waitForMe } from '@/lib/api/chats';
import { useNow } from '@/lib/use-now';
import { useAdapters } from '@/store/adapters';
import { useQuotaStore } from '@/store/quota';
import type { StoppedChat } from './StoppedRow';
import { StopAction, StopRow, useStopRequest } from './StopRow';

export function LimitRow({ chat, port }: StoppedChat) {
  const now = useNow();
  const installed = useAdapters().flatMap(({ id, installed }) => (installed ? [id] : []));
  const quotas = useQuotaStore((s) => s.byId);
  const { busy, run } = useStopRequest();
  const limit = limitStop(chat.stoppedBy, now);
  if (!limit) return null;
  const other = chat.temporary ? undefined : agentWithRoom(chat.adapterId, installed, quotas, now);
  const continueWith = (adapterId?: string) => run(continueChat(port, chat.id, adapterId), 'Couldn’t continue');
  const wait = (on: boolean) => run(waitForMe(port, chat.id, on), 'Couldn’t change when it continues');
  return (
    <StopRow testId="composer-limit" icon={ClockIcon} line={limitLine(limit, providerName(chat.adapterId), now)}>
      {limit.byItself && (
        <StopAction testId="composer-limit-wait" busy={busy} onClick={() => wait(true)}>
          Wait for me
        </StopAction>
      )}
      {!limit.byItself && limit.resetsAt != null && (
        <StopAction testId="composer-limit-resume" busy={busy} onClick={() => wait(false)}>
          Continue by itself
        </StopAction>
      )}
      {limit.resetsAt == null && (
        <StopAction testId="composer-limit-continue" busy={busy} main onClick={() => continueWith()}>
          Continue
        </StopAction>
      )}
      {other && (
        <StopAction testId="composer-limit-switch" busy={busy} main onClick={() => continueWith(other.id)}>
          Continue with {other.label}
        </StopAction>
      )}
    </StopRow>
  );
}
