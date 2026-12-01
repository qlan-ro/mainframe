/**
 * turn-phase — what a running turn's progress indicator says (`TurnProgress`, and the legacy list's status row).
 *
 * One source for every phase label. While the turn's text streams the indicator says nothing (`hidden`): the text
 * is the sign. Otherwise it says what the turn does now: Thinking while the model is waited on, a running step's own
 * row name ("Running cargo test", "Reading app.ts"), or what the turn waits on inside itself ("Waiting on 2 agents,
 * 1 command"); Stopping, Waiting on you, Compacting and a reconnect outrank those.
 */
import type { TranscriptMessage } from '@/features/chat/view-model/transcript-message';
import { partStatusOf } from '../view-model/aui-bridge';
import { isPlaceholder } from '../view-model/placeholder';
import { isChildWork, toolKind } from '../view-model/turn/tool-kind';
import { rowName, toolRowFacts } from '../view-model/turn/tool-row';
import { resolveToolStatus } from '../view-model/turn/tool-status';
import type { ToolPart } from '../view-model/turn/types';
import type { MainframeMessageMeta } from '../view-model/message-meta';

/**
 * `hidden`: the turn's text streams. `needs-you`: a request waits on the viewer. `label`: anything else; `identity`
 * is what a label holds for a second by (a reconnect's count changes its text, not its identity).
 */
export type TurnPhase =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'needs-you' }
  | { readonly kind: 'label'; readonly identity: string; readonly text: string };

export interface TurnPhaseInputs {
  readonly stopping: boolean;
  readonly compacting: boolean;
  readonly awaitingInput: boolean;
  /** A provider retry's label (`state.retry`), while one is pending: outranked by the three above. */
  readonly reconnecting: string | null;
}

export const HIDDEN: TurnPhase = { kind: 'hidden' };
export const NEEDS_YOU: TurnPhase = { kind: 'needs-you' };
const label = (text: string, identity = text): TurnPhase => ({ kind: 'label', identity, text });
const THINKING = label('Thinking');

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

const plural = (n: number, word: string) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : '');

/** "Waiting on 1 agent", "Waiting on 2 agents, 1 command": counts only, never what the work is. */
export function waitingLabel(agents: number, commands: number): string {
  return `Waiting on ${[plural(agents, 'agent'), plural(commands, 'command')].filter(Boolean).join(', ')}`;
}

/**
 * What the message's calls in progress say: one step by its own row's name, or what the turn waits on when an agent
 * runs among them or more than one command does.
 */
function runningPhase(running: readonly ToolPart[]): TurnPhase {
  const agents = running.filter((part) => isChildWork(part.toolName)).length;
  const commands = running.filter((part) => toolKind(part.toolName) === 'shell').length;
  if (agents || commands > 1) return label(waitingLabel(agents, commands));
  return label(rowName(toolRowFacts(running[running.length - 1]!, 'running')));
}

/** The model-facing phase of the anchor message: streaming its text, running its calls, or thinking. */
function streamPhase(message: TranscriptMessage | undefined, pendingToolIds: ReadonlySet<string>): TurnPhase {
  if (message?.role !== 'assistant') return THINKING;
  const running: ToolPart[] = [];
  let last: 'text' | 'other' | undefined;
  for (const [index, part] of message.content.entries()) {
    if ((part.type === 'text' || part.type === 'reasoning') && !part.text.trim()) continue;
    const status = partStatusOf(message, index, part);
    if (part.type === 'tool-call') {
      const tool = { ...part, status } as ToolPart;
      if (resolveToolStatus(tool, pendingToolIds) === 'running') running.push(tool);
    }
    last = part.type === 'text' && status.type === 'running' ? 'text' : 'other';
  }
  if (last === 'text') return HIDDEN;
  return running.length ? runningPhase(running) : THINKING;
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
