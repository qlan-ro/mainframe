/**
 * Late results: work that outlived the turn which started it and has ended. The
 * daemon stamps each end on the items that carry it, naming the launching call (`TurnItemMeta.completes`): a
 * delegated task's delivered result, a background agent's or command's notification, a Codex sub-agent's completion.
 * The rows read it here by call, so a "Completed" row lands in the turn that started the work, whichever turn is
 * current, and shows once that turn is loaded. Pure.
 */
import type { CompletionStatus, TurnCompletion } from '@qlan-ro/mainframe-types';
import type { TranscriptMessage } from '../transcript-message';
import type { Draft } from './turn-drafts';
import { messageMeta } from './turn-units';
import type { ToolPart } from './types';

export interface Completion {
  readonly status: CompletionStatus;
  /** The launching call, while its message is loaded. */
  readonly part?: ToolPart;
  /** The turn the launching call belongs to, while it is loaded. */
  readonly turnKey?: string;
}

const NONE: ReadonlyMap<string, Completion> = new Map();

/** The ends a message carries, once each: on its own stamp, or on any of its parts'. */
export function completesOf(message: TranscriptMessage): readonly TurnCompletion[] {
  const meta = messageMeta(message);
  const own = meta?.turn?.completes ?? [];
  const parts = (meta?.partTurns ?? []).flatMap((stamp) => stamp?.completes ?? []);
  if (!parts.length) return own;
  return [...new Map([...own, ...parts].map((end) => [end.call, end])).values()];
}

/** Whether two lists of ends say the same. */
export const sameCompletes = (a?: readonly TurnCompletion[], b?: readonly TurnCompletion[]): boolean =>
  (a?.length ?? 0) === (b?.length ?? 0) &&
  (a ?? []).every((end, index) => end.call === b![index]!.call && end.status === b![index]!.status);

/** Each ended call's end, the latest a loaded message says, with the call itself when it is loaded. */
export function completionsOf(
  messages: readonly TranscriptMessage[],
  drafts: readonly Draft[],
): ReadonlyMap<string, Completion> {
  const ends = new Map<string, CompletionStatus>();
  for (const message of messages) for (const { call, status } of completesOf(message)) ends.set(call, status);
  if (!ends.size) return NONE;
  const launched = new Map<string, { part: ToolPart; turnKey: string }>();
  for (const draft of drafts)
    for (const { part } of draft.units.flat())
      if (part.type === 'tool-call' && ends.has(part.toolCallId))
        launched.set(part.toolCallId, { part, turnKey: draft.key });
  return new Map([...ends].map(([call, status]) => [call, { status, ...launched.get(call) }]));
}
