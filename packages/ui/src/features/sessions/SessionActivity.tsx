import type { ReactNode } from 'react';
import { limitStop, resetWhen } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import { ClockIcon } from 'lucide-react';
import { formatClock } from '@/lib/format-clock';
import { cn } from '@/lib/utils';
import { useNow } from '@/lib/use-now';
import { Spinner } from '@/components/ui/spinner';
import { STATE_WORDS, StateIcon } from '../shared/StateWord';
import { formatElapsed } from './compact-time';
import type { SessionCustom } from './view-model/chat-to-thread-custom';
import { sessionStatus } from './view-model/session-status';

interface Props {
  custom: SessionCustom;
  unread: boolean;
}

interface Activity {
  icon?: ReactNode;
  word: string;
  tone?: string;
  when?: string;
  said?: string | null | false;
}

function activityOf({ custom, unread }: Props, now: number): Activity {
  const status = sessionStatus(custom);
  if (status === 'running') return { icon: <Spinner aria-hidden className="size-3.5 text-live" />, word: 'Working' };
  const ago = (since: number) => {
    const elapsed = formatElapsed(since, now);
    return elapsed ? `${elapsed} ago` : 'just now';
  };
  if (status === 'needs-you') {
    const { waitingReason: reason, waitingText, updatedAt } = custom;
    const elapsed = formatElapsed(updatedAt, now);
    return {
      icon: <StateIcon state={reason ?? 'needs-you'} silent />,
      word: reason ? STATE_WORDS[reason] : 'Needs you',
      tone: 'text-warning',
      when: elapsed ? `for ${elapsed}` : 'just now',
      said: waitingText,
    };
  }
  const limit = limitStop(custom.stoppedBy, now);
  if (limit) {
    return {
      icon: limit.byItself ? <ClockIcon aria-hidden className="size-3.5" /> : <StateIcon state="failed" silent />,
      word: 'Limit reached',
      tone: limit.byItself ? 'text-popover-foreground' : 'text-fail',
      when:
        limit.resetsAt == null
          ? undefined
          : `${limit.byItself ? 'continues' : 'resets'} ${resetWhen(limit.resetsAt, now, formatClock)}`,
      said: custom.lastAnswer,
    };
  }
  if (custom.failedAt)
    return {
      icon: <StateIcon state="failed" silent />,
      word: STATE_WORDS.failed,
      tone: 'text-fail',
      when: ago(Date.parse(custom.failedAt)),
      said: custom.failureReason,
    };
  if (!unread) return { word: `Last active ${ago(custom.updatedAt)}`, said: custom.lastAnswer };
  return {
    icon: <span aria-hidden className="mx-[3px] size-2 rounded-full bg-accent-fill" />,
    word: 'New answer',
    tone: 'text-popover-foreground',
    when: ago(custom.updatedAt),
    said: custom.lastAnswer,
  };
}

/** The card's state: what happened and since when, then the question, the answer or the reason. */
export function SessionActivity(props: Props) {
  const { icon, word, tone, when, said } = activityOf(props, useNow());
  return (
    <div className="text-meta text-muted-foreground">
      <p className="flex items-center gap-1.5">
        {icon}
        <span className={cn(icon && 'font-medium', tone)}>{word}</span>
        {when}
      </p>
      {said && <p className="mt-0.5 line-clamp-2 break-words text-popover-foreground">{said}</p>}
    </div>
  );
}
