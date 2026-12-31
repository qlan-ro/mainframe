/**
 * An agent's request to hand the chat off (`chat_move_propose`): a card while it
 * waits for the owner, one line once it is decided, a message withdrew it or the
 * chat moved without it. The worker keeps its state, so a reload shows the same.
 */
import { lazy, Suspense } from 'react';
import { useAuiState } from '@assistant-ui/react';
import type { MoveRequestStatus } from '@qlan-ro/mainframe-types';
import { proposedMove } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { useMoveRequest } from '@/features/session-moves/move-requests';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';
import { useOwnChatState } from '../../runtime/own-chat-state';
import { ResultBlock } from '../../tools/bodies/ResultText';
import { RowDisclosure, traceStatus } from './RowDisclosure';
import { RowGlyph } from './RowGlyph';
import { useToolFacts, type ToolRowProps } from './ToolRow';
import { KIND_ICONS, STATUS_WORDS } from './tool-icons';

const MoveRequestCard = lazy(() => import('@/features/session-moves/MoveRequestCard'));

const OUTCOMES: Record<MoveRequestStatus, string> = {
  pending: 'waiting for you',
  withdrawn: 'withdrawn by a new message',
  declined: 'not moved',
  accepted: 'handed off',
};

export function MoveRequestRow({ unit, part }: Pick<ToolRowProps, 'unit' | 'part'>) {
  const facts = useToolFacts({ unit, part });
  const { status } = facts;
  const chatId = useOwnChatState((state) => state.chatConfig?.id);
  const running = useAuiState((s) => s.thread.isRunning);
  const request = useMoveRequest(chatId, proposedMove(part)?.requestId, running);
  const moved = useOwnChatState((state) => state.chatConfig?.moved != null);
  const outcome = moved && request?.status === 'pending' ? 'accepted' : request?.status;
  const line = (
    <RowDisclosure
      rowKey={unit.key}
      testId={`chat-row-${part.toolCallId}`}
      name={`${facts.verb} ${facts.target}`.trim()}
      statusWord={STATUS_WORDS[status]}
      icon={<RowGlyph icon={KIND_ICONS['move-request']} status={status} />}
      verb={facts.verb}
      target={facts.target}
      receipt={outcome ? OUTCOMES[outcome] : facts.receipt}
      status={traceStatus(status)}
      tool={part.toolName}
      output
      anchor={{ 'data-activity-id': part.toolCallId }}
    >
      {status === 'failed' || status === 'denied' ? (
        <ResultBlock part={part} failed={status === 'failed'} testId="move-request-result" />
      ) : undefined}
    </RowDisclosure>
  );
  if (!request || outcome !== 'pending') return line;
  return (
    <MfErrorBoundary hidden>
      <Suspense fallback={line}>
        <MoveRequestCard request={request} />
      </Suspense>
    </MfErrorBoundary>
  );
}
