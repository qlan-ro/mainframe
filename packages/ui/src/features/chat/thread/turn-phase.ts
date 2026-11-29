/**
 * turn-phase — what the transcript's turn status row says while a turn runs.
 *
 * The row reports the turn's phase only (Thinking / Writing / Working …). Naming
 * the current tool is its own row's job, so the
 * row never repeats a step the transcript already shows.
 */
import type { TranscriptMessage } from '@/features/chat/view-model/transcript-message';
import { partStatusOf } from '../view-model/aui-bridge';
import { isPlaceholder } from '../view-model/placeholder';
import { resolveToolStatus } from '../view-model/turn/tool-status';
import type { ToolPart } from '../view-model/turn/types';
import type { MainframeMessageMeta } from '../view-model/message-meta';

export type TurnPhase =
  'Needs your input' | 'Stopping' | 'Compacting' | 'Reconnecting' | 'Thinking' | 'Writing' | 'Working';
export interface TurnPhaseInputs {
  readonly stopping: boolean;
  readonly compacting: boolean;
  readonly awaitingInput: boolean;
  /** A provider retry is pending (`state.retry`): replaces Thinking/Writing/Working, outranked by the three above. */
  readonly reconnecting: boolean;
}

/** Stopping, Needs your input and Compacting outrank a pending reconnect. */
export const outranksReconnect = (inputs: Omit<TurnPhaseInputs, 'reconnecting'>): boolean =>
  inputs.stopping || inputs.awaitingInput || inputs.compacting;

const isQueued = (message: TranscriptMessage) =>
  (message.metadata?.custom?.mainframe as MainframeMessageMeta | undefined)?.queued === true;

/**
 * The message the row follows: the newest one that is not a queued, not-yet-sent
 * prompt. Never assistant-ui's stand-in: its id is new on every update, which
 * would restart the row, and it comes after the queued prompts.
 */
export function statusAnchorId(messages: readonly TranscriptMessage[]): string | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    if (!isQueued(messages[index]!) && !isPlaceholder(messages[index])) return messages[index]!.id;
  }
  return null;
}

/** The model-facing phase of the anchor message: reasoning, answering, or running a tool. */
function streamPhase(message: TranscriptMessage | undefined, pendingToolIds: ReadonlySet<string>): TurnPhase {
  if (message?.role !== 'assistant') return 'Thinking';
  for (let index = message.content.length - 1; index >= 0; index--) {
    const part = message.content[index]!;
    if (part.type === 'text' && !part.text.trim()) continue;
    const status = partStatusOf(message, index, part);
    if (part.type === 'text' && status.type === 'running') return 'Writing';
    if (part.type === 'tool-call') {
      const tool = { ...part, status } as ToolPart;
      return resolveToolStatus(tool, pendingToolIds) === 'running' ? 'Working' : 'Thinking';
    }
    return 'Thinking';
  }
  return 'Thinking';
}

export function turnPhase(
  inputs: TurnPhaseInputs,
  messages: readonly TranscriptMessage[],
  pendingToolIds: ReadonlySet<string>,
): TurnPhase {
  if (inputs.stopping) return 'Stopping';
  if (inputs.awaitingInput) return 'Needs your input';
  if (inputs.compacting) return 'Compacting';
  if (inputs.reconnecting) return 'Reconnecting';
  const anchor = statusAnchorId(messages);
  return streamPhase(
    messages.find((message) => message.id === anchor),
    pendingToolIds,
  );
}

/** "1 running task" / "3 running tasks". */
export function runningTasksLabel(count: number): string {
  return `${count} running task${count === 1 ? '' : 's'}`;
}
