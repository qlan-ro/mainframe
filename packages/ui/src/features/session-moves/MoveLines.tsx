/** Where a move stands, at the message box: in its place while the chat is on its way, above it when it stayed. */
import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { workerInSentence } from '@/lib/daemon/local-target';
import { openHandOff } from './hand-off-request';
import { cancelMove } from './move-runner';
import { clearMove, type Move, type MoveState } from './moves';
import type { Problem } from './review-rules';

function underWay(to: string, state: MoveState): string {
  if (state.kind === 'checking') return `Checking whether the session moved to ${to}…`;
  if (state.kind === 'arriving')
    return state.waiting
      ? `Moved to ${to}. It opens there once ${to} answers.`
      : `Moving to ${to}. Opening the session…`;
  if (state.kind === 'moving' && state.phase === 'commit') return `Moving to ${to}. Handing the session over…`;
  return `Moving to ${to}. Copying to a fresh worktree…`;
}

function Line({ testId, icon, children }: { testId: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div data-testid={testId} className="flex min-w-0 items-center gap-2 px-1.5 py-2 text-xs text-muted-foreground">
      {icon}
      {children}
    </div>
  );
}

export function MovingLine({ move: { moveId, to, state } }: { move: Move }) {
  const cancellable = state.kind === 'moving' && state.phase !== 'commit';
  return (
    <Line testId="session-moving" icon={<Spinner aria-hidden className="shrink-0 text-live" />}>
      <span role="status" className="min-w-0 flex-1 wrap-anywhere">
        {underWay(workerInSentence(to), state)}
        {cancellable && ' Keep Mainframe open until it’s done.'}
      </span>
      {cancellable && (
        <Button size="xs" variant="outline" onClick={() => cancelMove(moveId)} data-testid="session-moving-cancel">
          Cancel
        </Button>
      )}
    </Line>
  );
}

export const problemText = ({ title, detail }: Problem) =>
  [title, detail]
    .filter(Boolean)
    .map((part) => (/[.!?…]$/.test(part) ? part : `${part}.`))
    .join(' ');

export function MoveFailedLine({ move, chat }: { move: Move; chat: Chat }) {
  const { moveId, state } = move;
  if (state.kind !== 'failed') return null;
  const { again, problem } = state;
  const { id: chatId, projectId: localId, title, adapterId } = chat;
  return (
    <Line testId="session-move-failed" icon={<TriangleAlert aria-hidden className="size-4 shrink-0 text-fail" />}>
      <span role="alert" className="min-w-0 flex-1 wrap-anywhere">
        <span className="text-fail">Couldn’t hand off.</span> {problemText(problem)}
      </span>
      <Button size="xs" variant="ghost" onClick={() => clearMove(moveId)} data-testid="session-move-dismiss">
        Dismiss
      </Button>
      <Button
        size="xs"
        variant="outline"
        onClick={() => openHandOff({ chatId, localId, title, adapterId, suggestion: again.suggestion, again })}
        data-testid="session-move-again"
      >
        Try again
      </Button>
    </Line>
  );
}
