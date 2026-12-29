import { useEffect, useRef, useState } from 'react';
import { clock } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import { Button } from '@/components/ui/button';
import { waitForAnswer } from '@/lib/api/chats';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { useChatExtrasSelector } from '../runtime/chat-extras';
import type { AskQuestion } from './answers';
import { isRecommended } from './question-choice';
import { GATE_BODY_INSET } from './shared/GateShell';

function whatHappens(questions: readonly AskQuestion[]): string {
  const recommended = questions.filter(({ options }) => options?.some(({ label }) => isRecommended(label))).length;
  if (recommended === 0) return 'the agent decides itself';
  if (recommended < questions.length) return 'it goes on with the recommended ones and decides the rest';
  return `it goes on with the recommended ${questions.length === 1 ? 'one' : 'ones'}`;
}

/** In Unattended: when the agent goes on without an answer, and the way to stop that. */
export function QuestionClock(props: {
  chatId: string;
  requestId: string;
  goesOnAt: number;
  questions: readonly AskQuestion[];
  /** The person has begun to answer, which stops the clock too. */
  answering: boolean;
}) {
  const { chatId, requestId, goesOnAt, questions, answering } = props;
  const port = useChatExtrasSelector((extras) => extras?.port);
  const [busy, setBusy] = useState(false);
  const wait = () => {
    setBusy(true);
    void waitForAnswer(port, chatId, requestId)
      .catch((error: unknown) => mfToast.error('Couldn’t make it wait', { description: errorMessage(error) }))
      .finally(() => setBusy(false));
  };
  const stopped = useRef(false);
  useEffect(() => {
    if (!answering || stopped.current) return;
    stopped.current = true;
    wait();
  });
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-x-2 pr-4 pb-2', GATE_BODY_INSET)}>
      <span role="status" data-testid="chat-question-clock" className="text-meta text-muted-foreground">
        No answer by {clock(goesOnAt)}: {whatHappens(questions)}.
      </span>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        data-testid="chat-question-wait"
        aria-disabled={busy}
        onClick={busy ? undefined : wait}
        className="-mr-2 ml-auto text-accent-ink aria-disabled:opacity-50"
      >
        Wait for me
      </Button>
    </div>
  );
}
