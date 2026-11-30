import type { TranscriptMessage } from '@/features/chat/view-model/transcript-message';
import { isPlaceholder } from '../placeholder';
import { hasTimeMarker } from '../time-markers';
import { SkillMatcher } from './skill-matcher';
import { taskResultsIn } from './task-results';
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
  providerTurn?: string;
  turnGroup?: string;
  /** Where its last message is, and the last one that says anything. */
  index: number;
  said: number;
  lastVisible?: TranscriptMessage;
  /** Where the last error message inside it is. */
  error: number;
}

export interface Drafts {
  readonly drafts: readonly Draft[];
  /** The draft the transcript ends in; none under a message that was sent and has no answer yet. */
  readonly last: Draft | undefined;
  readonly skills: SkillMatcher;
}

function providerTurnOf(units: readonly TurnUnit[]): string | undefined {
  for (const { presentation } of units) if (presentation) return `${presentation.provider}:${presentation.turnId}`;
  return undefined;
}

/** A queued prompt and one the daemon has not confirmed, which may have failed, are not in the transcript. */
function sent(message: TranscriptMessage): boolean {
  const meta = messageMeta(message);
  return meta?.queued !== true && meta?.pending !== true;
}

function notificationOf(meta: ReturnType<typeof messageMeta>, seen: Set<string>): string | undefined {
  const event = meta?.hiddenPromptEvent;
  if (!event || !meta.turnGroup) return event;
  if (seen.has(meta.turnGroup)) return undefined;
  seen.add(meta.turnGroup);
  return event;
}

function append(
  draft: Draft,
  message: TranscriptMessage,
  units: readonly TurnUnit[],
  index: number,
  providerTurn: string | undefined,
  group: string | undefined,
  follows: boolean,
): void {
  draft.providerTurn = providerTurn ?? draft.providerTurn;
  draft.turnGroup = group ?? draft.turnGroup;
  draft.follows.push(follows);
  draft.messages.push(message);
  draft.units.push(units);
  draft.index = index;
  if (units.length) {
    draft.said = index;
    draft.lastVisible = message;
  }
}

export function draftTurns(messages: readonly TranscriptMessage[], scope: TurnScope, cache: TurnCache): Drafts {
  const drafts: Draft[] = [];
  const skills = new SkillMatcher();
  const notified = new Set<string>();
  let open: Draft | undefined;
  let compacted = false;
  for (const [index, message] of messages.entries()) {
    if (isPlaceholder(message)) continue;
    const meta = messageMeta(message);
    if (message.role === 'user') {
      if (meta?.steered) {
        if (open) open.partStarts.push(open.messages.length);
        continue;
      }
      if (!sent(message)) continue;
      // A delegated task's result coming back is no message of the viewer's. The agent goes on with the turn it was
      // in: its work joins that turn's work row, and what it said before is a step of the turn like any other text.
      if (taskResultsIn(message).length) continue;
      open = undefined;
      continue;
    }
    if (message.role === 'system') {
      if (meta?.providerSwitch) open = undefined;
      else if (meta?.isCompacted || meta?.compaction) compacted = true;
      else if (meta?.skillLoaded) skills.claim(message.id, meta.skillLoaded, open?.units.flat() ?? []);
      continue;
    }
    if (meta?.errorText !== undefined) {
      if (open) open.error = index; // drawn on its own, as the error it is
      continue;
    }
    const units = cache.units(message, scope);
    const providerTurn = providerTurnOf(units);
    const group = meta?.turnGroup;
    const changedGroup =
      open?.turnGroup && group
        ? open.turnGroup !== group
        : open?.providerTurn && providerTurn && open.providerTurn !== providerTurn;
    if (compacted && changedGroup) open = undefined;
    compacted = false;
    if (!open) {
      const key = JSON.stringify([scope.rootThreadId, scope.ancestors, message.id]);
      open = {
        key,
        messages: [],
        units: [],
        partStarts: [],
        follows: [],
        notifications: new Map(),
        index,
        said: -1,
        error: -1,
      };
      drafts.push(open);
    }
    const notification = notificationOf(meta, notified);
    if (notification) open.notifications.set(message.id, notification);
    const starts = Boolean(changedGroup || notification) && open.messages.length > 0;
    if (starts) open.partStarts.push(open.messages.length);
    // Directly after the draft's last message, in the same part, with no time marker above it.
    const follows =
      open.messages.length > 0 &&
      index === open.index + 1 &&
      !starts &&
      !open.partStarts.includes(open.messages.length) &&
      !hasTimeMarker(messages, index);
    append(open, message, units, index, providerTurn, group, follows);
  }
  return { drafts, last: open, skills };
}
