import { useEffect, useState } from 'react';
import type { PermissionOption } from '@qlan-ro/mainframe-types';
import type { BotDecision, BotPermission, ToolInput } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { Button } from '@/components/ui/button';
import { GateSlot, useReplyOnce } from '../chat/gates/GateSlot';
import { PermissionGate } from '../chat/gates/PermissionGate';

/** The two answers a worker takes, in the order and words of the app's other requests. */
const OPTIONS: PermissionOption[] = [
  { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'deny', name: 'Reject', kind: 'reject_once' },
];

interface Props {
  ask: BotPermission;
  review: (permissionId: string) => Promise<ToolInput>;
  decide: (permissionId: string, decision: BotDecision) => Promise<void>;
}

function useToolInput(review: Props['review'], id: string) {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ attempt: number; input: ToolInput | null }>();
  useEffect(() => {
    let active = true;
    void review(id).then(
      (input) => active && setAnswer({ attempt, input }),
      () => active && setAnswer({ attempt, input: null }),
    );
    return () => {
      active = false;
    };
  }, [review, id, attempt]);
  return { input: answer?.attempt === attempt ? answer.input : undefined, retry: () => setAttempt((n) => n + 1) };
}

/** What a shared bot asks its reader to allow, on the app's own permission card. */
export function BotRequest({ ask, review, decide }: Props) {
  const { input, retry } = useToolInput(review, ask.id);
  const reply = useReplyOnce(({ behavior }) => decide(ask.id, behavior === 'allow' ? 'allow' : 'deny'));
  if (input === undefined)
    return (
      <p role="status" className="mb-2 text-meta text-muted-foreground" data-testid="shared-bot-request-loading">
        Loading the request…
      </p>
    );
  if (input === null)
    return (
      <div
        role="alert"
        className="mb-2 flex items-center gap-2 text-meta text-fail"
        data-testid="shared-bot-request-failed"
      >
        The bot’s request could not be loaded.
        <Button variant="outline" size="xs" data-testid="shared-bot-request-retry" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  const request = { requestId: ask.id, toolUseId: ask.id, toolName: ask.toolName, input, suggestions: [] };
  return (
    <GateSlot>
      <PermissionGate entry={{ requestId: ask.id, request, askedAt: 0, options: OPTIONS }} reply={reply} />
    </GateSlot>
  );
}
