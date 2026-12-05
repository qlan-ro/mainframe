/**
 * turn-phase — what a running turn's progress indicator says (`TurnProgress`, and the legacy list's status row).
 *
 * One source for every phase label. The indicator shows only when nothing on screen already shows activity: it is
 * hidden while the turn's text streams and while any of its rows runs (a step, a grouped run's live row, an agent's
 * card, a background command's row), and it never repeats a step's words. Otherwise it says Thinking: at once after
 * the send, before anything comes back, and after a quiet second between steps (`quiet`). Waiting on you, Stopping,
 * Compacting and a reconnect outrank those; "Waiting on 2 agents, 1 command" shows only for waited-on work no loaded
 * row shows running.
 */
import {
  messageMeta,
  type TranscriptMessage,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { partStatusOf } from '../view-model/aui-bridge';
import { isPlaceholder } from '@qlan-ro/mainframe-client-core/transcript/view-model/placeholder';
import { resolveToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';

/**
 * `hidden`: something on screen shows the turn works (its streaming text, a running row). `needs-you`: a request
 * waits on the viewer. `quiet`: nothing shows activity; Thinking once that has lasted a second (`QUIET_MS`).
 * `label`: anything else; `identity` is what a label holds for a second by (a reconnect's count changes its text,
 * not its identity).
 */
export type TurnPhase =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'needs-you' }
  | { readonly kind: 'quiet' }
  | { readonly kind: 'label'; readonly identity: string; readonly text: string };

/** How long a quiet gap lasts before the indicator says Thinking. */
export const QUIET_MS = 1000;

export interface TurnPhaseInputs {
  readonly stopping: boolean;
  readonly compacting: boolean;
  readonly awaitingInput: boolean;
  /** A provider retry's label (`state.retry`), while one is pending: outranked by the three above. */
  readonly reconnecting: string | null;
  /** Calls whose rows show work going on although the call returned: a background command's, a live agent's. */
  readonly runningRows?: { has(toolCallId: string): boolean };
  /** Agents and commands the turn waits on that no loaded row shows running. */
  readonly unseen?: { readonly agents: number; readonly commands: number };
}

export const HIDDEN: TurnPhase = { kind: 'hidden' };
export const NEEDS_YOU: TurnPhase = { kind: 'needs-you' };
const label = (text: string, identity = text): TurnPhase => ({ kind: 'label', identity, text });
export const THINKING = label('Thinking');
export const QUIET: TurnPhase = { kind: 'quiet' };
const NONE = { has: () => false };

const isQueued = (message: TranscriptMessage) =>
  (message.metadata?.custom?.mainframe as MainframeMessageMeta | undefined)?.queued === true;

/**
 * The message the indicator follows: the newest one that is not a queued, not-yet-sent
 * prompt. Never assistant-ui's stand-in: its id is new on every update, which
 * would restart the row, and it comes after the queued prompts.
 */
export function statusAnchorId(messages: readonly TranscriptMessage[]): string | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    if (!isQueued(messages[index]!) && !isPlaceholder(messages[index])) return messages[index]!.id;
  }
  return null;
}

function hasVisibleContent(message: TranscriptMessage): boolean {
  if (message.role !== 'assistant' || messageMeta(message)?.errorText) return true;
  return message.content.some((part) =>
    part.type === 'text' || part.type === 'reasoning' ? Boolean(part.text.trim()) : true,
  );
}

export function visibleTailId(messages: readonly TranscriptMessage[]): string | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!;
    if (!isPlaceholder(message) && hasVisibleContent(message)) return message.id;
  }
  return null;
}

const plural = (n: number, word: string) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : '');

/** "Waiting on 1 agent", "Waiting on 2 agents, 1 command": counts only, never what the work is. */
export function waitingLabel(agents: number, commands: number): string {
  return `Waiting on ${[plural(agents, 'agent'), plural(commands, 'command')].filter(Boolean).join(', ')}`;
}

type Activity = 'none' | 'shown' | 'quiet';

/**
 * What the running turn shows of itself, from its messages after the prompt that opened it: nothing yet (`none`),
 * activity of its own (`shown`: its newest text streams, or a row runs), or neither (`quiet`).
 */
function activity(
  messages: readonly TranscriptMessage[],
  pendingToolIds: ReadonlySet<string>,
  runningRows: { has(toolCallId: string): boolean },
): Activity {
  const anchor = statusAnchorId(messages);
  let said = false;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!;
    if (message.role === 'user') {
      if (isQueued(message)) continue;
      break;
    }
    if (message.role !== 'assistant' || isPlaceholder(message)) continue;
    let last: 'text' | 'other' | undefined;
    for (const [at, part] of message.content.entries()) {
      if ((part.type === 'text' || part.type === 'reasoning') && !part.text.trim()) continue;
      said = true;
      const status = partStatusOf(message, at, part);
      if (part.type === 'tool-call') {
        const tool = { ...part, status } as ToolPart;
        if (resolveToolStatus(tool, pendingToolIds) === 'running' || runningRows.has(part.toolCallId)) return 'shown';
      }
      last = part.type === 'text' && status.type === 'running' ? 'text' : 'other';
    }
    if (last === 'text' && message.id === anchor) return 'shown';
  }
  return said ? 'quiet' : 'none';
}

export function turnPhase(
  inputs: TurnPhaseInputs,
  messages: readonly TranscriptMessage[],
  pendingToolIds: ReadonlySet<string>,
): TurnPhase {
  if (inputs.stopping) return label('Stopping');
  if (inputs.awaitingInput) return NEEDS_YOU;
  if (inputs.compacting) return label('Compacting');
  if (inputs.reconnecting !== null) return label(inputs.reconnecting, 'Reconnecting');
  const shown = activity(messages, pendingToolIds, inputs.runningRows ?? NONE);
  if (shown === 'shown') return HIDDEN;
  const { agents = 0, commands = 0 } = inputs.unseen ?? {};
  if (agents || commands) return label(waitingLabel(agents, commands));
  return shown === 'none' ? THINKING : QUIET;
}

/** "1 running task" / "3 running tasks". */
export function runningTasksLabel(count: number): string {
  return `${count} running task${count === 1 ? '' : 's'}`;
}
