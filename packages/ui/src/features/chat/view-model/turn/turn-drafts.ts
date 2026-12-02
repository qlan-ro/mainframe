/**
 * Messages → turn drafts, by the daemon's turn stamps (todo #467). One rule for a
 * chat's own transcript and a sub-agent's: a prompt at part 0 ends the open turn (a
 * delivered result is such a prompt: the turn it wakes is its own),
 * a reply stamped with another turn (in a sub-agent's steps, another round) opens
 * one, and a new part starts where the stamp's part changes (a steered prompt, a
 * delivered result, a background reply).
 */
import type { TurnFacts, TurnItemMeta } from '@qlan-ro/mainframe-types';
import type { TranscriptMessage } from '@/features/chat/view-model/transcript-message';
import { isPlaceholder } from '../placeholder';
import { hasTimeMarker } from '../time-markers';
import type { TurnCache } from './turn-cache';
import { messageMeta } from './turn-units';
import type { TurnScope, TurnUnit } from './types';

export interface Draft {
  readonly key: string;
  readonly messages: TranscriptMessage[];
  readonly units: (readonly TurnUnit[])[];
  readonly partStarts: number[];
  /** Per message: it comes directly after the draft's previous message, with nothing drawn between them. */
  readonly follows: boolean[];
  readonly notifications: Map<string, string>;
  /** The turn its messages are stamped with. */
  turnId?: string;
  /** Where its messages are placed (`draftKey`). */
  placedAt?: string;
  /** The part its last message is stamped with. */
  part?: number;
  /**
   * The whole turn's facts, from the turn's first item: the prompt before it, a marker leading it, or its own. In a
   * sub-agent's steps each round of the agent's is a draft of its own, with its own facts.
   */
  facts?: TurnFacts;
  /** Where its last message is. */
  index: number;
}

export interface Drafts {
  readonly drafts: readonly Draft[];
  /** The draft the transcript ends in; none under a message that was sent and has no answer yet. */
  readonly last: Draft | undefined;
}

/**
 * Which draft a stamp places its message in: its turn, or in a sub-agent's steps the agent's round. A Codex card
 * reopened inside one parent turn keeps that turn's `id` on every round; `round` tells them apart, and the card's
 * steps and the agent's own pages number it alike, so copies of both join.
 */
export function draftKey(stamp: TurnItemMeta): string {
  return stamp.round === undefined ? stamp.id : `round:${stamp.round}`;
}

/** A queued prompt and one the daemon has not confirmed, which may have failed, are not in the transcript. */
function sent(message: TranscriptMessage): boolean {
  const meta = messageMeta(message);
  return meta?.queued !== true && meta?.pending !== true;
}

/** The stamp a reply is placed by: its first item's. */
function replyStamp(message: TranscriptMessage, units: readonly TurnUnit[]): TurnItemMeta | undefined {
  return messageMeta(message)?.turn ?? units.find((unit) => unit.stamp)?.stamp;
}

function factsIn(message: TranscriptMessage, units: readonly TurnUnit[]): TurnFacts | undefined {
  return messageMeta(message)?.turn?.facts ?? units.find((unit) => unit.stamp?.facts)?.stamp?.facts;
}

function openDraft(scope: TurnScope, message: TranscriptMessage, index: number, lead?: TurnItemMeta): Draft {
  return {
    key: JSON.stringify([scope.rootThreadId, scope.ancestors, message.id]),
    messages: [],
    units: [],
    partStarts: [],
    follows: [],
    notifications: new Map(),
    facts: lead?.facts,
    index,
  };
}

function append(draft: Draft, message: TranscriptMessage, units: readonly TurnUnit[], index: number, follows: boolean) {
  draft.follows.push(follows);
  draft.messages.push(message);
  draft.units.push(units);
  draft.index = index;
}

export function draftTurns(messages: readonly TranscriptMessage[], scope: TurnScope, cache: TurnCache): Drafts {
  const drafts: Draft[] = [];
  let open: Draft | undefined;
  /** The stamp of what leads the next turn (its prompt, or a marker before it), while no turn is open. */
  let lead: TurnItemMeta | undefined;
  for (const [index, message] of messages.entries()) {
    if (isPlaceholder(message)) continue;
    const meta = messageMeta(message);
    const stamp = meta?.turn;
    if (message.role === 'user') {
      if (!sent(message)) continue;
      // A steered prompt goes on in the turn it came in: the reply after it opens the next part. In a sub-agent's
      // steps, so does any prompt of the agent's round its draft already holds (a result delivered to it).
      if (
        stamp &&
        (stamp.part > 0 ||
          ((meta?.steered === true || stamp.round !== undefined) && open?.placedAt === draftKey(stamp)))
      )
        continue;
      open = undefined;
      lead = stamp;
      continue;
    }
    if (message.role === 'system') {
      if (!open && stamp?.facts) lead = stamp;
      continue;
    }
    // An error is drawn on its own, as the error it is; how it ended the turn is in the turn's facts.
    if (meta?.errorText !== undefined) continue;
    const units = cache.units(message, scope);
    const placed = replyStamp(message, units);
    const at = placed && draftKey(placed);
    if (open?.placedAt !== undefined && at !== undefined && at !== open.placedAt) open = undefined;
    if (!open) {
      open = openDraft(scope, message, index, lead && (!at || draftKey(lead) === at) ? lead : undefined);
      drafts.push(open);
      lead = undefined;
    }
    open.turnId ??= placed?.id;
    open.placedAt ??= at;
    open.facts = factsIn(message, units) ?? open.facts;
    const starts =
      open.messages.length > 0 && placed !== undefined && open.part !== undefined && placed.part !== open.part;
    if (starts) open.partStarts.push(open.messages.length);
    if (placed) open.part = placed.part;
    // What woke the agent for a background reply, once, on the message its part starts with.
    if (meta?.hiddenPromptEvent && (starts || open.messages.length === 0))
      open.notifications.set(message.id, meta.hiddenPromptEvent);
    // Directly after the draft's last message, in the same part, with no time marker above it.
    const follows = open.messages.length > 0 && index === open.index + 1 && !starts && !hasTimeMarker(messages, index);
    append(open, message, units, index, follows);
  }
  return { drafts, last: open };
}
