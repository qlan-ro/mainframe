import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useState } from 'react';
import type { PermissionOption } from '@qlan-ro/mainframe-types';
import type { BotDecision, BotPermission, ToolInput } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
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
  /** Asks for the details again where `review` only hands them on. */
  reload?: () => void;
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
export function BotRequest({ ask, review, decide, reload }: Props) {
  const { input, retry: again } = useToolInput(review, ask.id);
  const retry = reload ?? again;
  const reply = useReplyOnce(({ behavior }) => decide(ask.id, behavior === 'allow' ? 'allow' : 'deny'));
  if (input === undefined)
    return (
      <div data-testid="shared-bot-request-loading">
        <StateRow
          state="loading"
          message="Loading the request…"
          onRetry={retry}
          testId="shared-bot-request-loading-retry"
        />
      </div>
    );
  if (input === null)
    return (
      <div data-testid="shared-bot-request-failed">
        <StateRow
          state="failed"
          message="Couldn’t load the bot’s request"
          reason="the worker didn’t answer"
          onRetry={retry}
          testId="shared-bot-request-retry"
        />
      </div>
    );
  const request = { requestId: ask.id, toolUseId: ask.id, toolName: ask.toolName, input, suggestions: [] };
  return (
    <GateSlot inChat>
      <PermissionGate
        entry={{ requestId: ask.id, request, askedAt: 0, options: OPTIONS }}
        reply={reply}
        context={{ more: 0, elsewhere: true }}
      />
    </GateSlot>
  );
}
