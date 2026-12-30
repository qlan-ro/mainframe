/**
 * Identity across rebuilds. The model is rebuilt on every streamed chunk;
 * messages, turns and slices a chunk did not touch keep their objects, so the
 * rows that read them do not re-render.
 */
import type { TurnCompletion } from '@qlan-ro/mainframe-types';
import type { TranscriptMessage } from '../transcript-message';
import { messageUnits } from './turn-units';
import { completesOf, sameCompletes, type CompletionSources, type Linked } from './completions';
import type { Draft } from './turn-drafts';
import type { MessageSlice, ToolPart, Turn, TurnScope, TurnUnit } from './types';

const same = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((value, i) => value === b[i]);

function sameSlice(a: MessageSlice, b: MessageSlice): boolean {
  return (
    a.turnKey === b.turnKey &&
    a.hiddenPromptEvent === b.hiddenPromptEvent &&
    sameCompletes(a.opens, b.opens) &&
    a.header === b.header &&
    a.footer === b.footer &&
    a.follows === b.follows &&
    same(a.work, b.work) &&
    same(a.markers, b.markers) &&
    same(a.answer, b.answer)
  );
}

function sameTurn(a: Turn, b: Turn): boolean {
  return (
    a.running === b.running &&
    a.live === b.live &&
    a.unclear === b.unclear &&
    a.needsYou === b.needsYou &&
    a.ended === b.ended &&
    a.durationMs === b.durationMs &&
    a.costUsd === b.costUsd &&
    a.lastMessageId === b.lastMessageId &&
    a.hasWork === b.hasWork &&
    same(a.failed, b.failed) &&
    same(a.failedKinds, b.failedKinds) &&
    same(a.retried, b.retried) &&
    same(a.workKeys, b.workKeys) &&
    JSON.stringify(a.drafts) === JSON.stringify(b.drafts) &&
    a.settledSteps.length === b.settledSteps.length &&
    a.settledSteps.every(
      ({ id, succeeded, failed, stands }, i) =>
        id === b.settledSteps[i]?.id &&
        succeeded === b.settledSteps[i]?.succeeded &&
        failed === b.settledSteps[i]?.failed &&
        stands === b.settledSteps[i]?.stands,
    ) &&
    a.children.length === b.children.length &&
    a.children.every((child, i) => {
      const other = b.children[i]!;
      return (
        child.toolCallId === other.toolCallId &&
        child.status === other.status &&
        child.taskChatId === other.taskChatId &&
        child.taskId === other.taskId &&
        child.taskStatus === other.taskStatus &&
        JSON.stringify(child.call) === JSON.stringify(other.call) &&
        child.workflowTaskId === other.workflowTaskId
      );
    })
  );
}

interface Built {
  readonly turn: Turn;
  readonly slices: readonly MessageSlice[];
}
interface CachedTurn extends Built {
  readonly messages: readonly TranscriptMessage[];
  readonly units: readonly (readonly TurnUnit[])[];
  /** Whatever else the turn is built from. */
  readonly state: string;
  /** Its calls by id, read once there is a late result to link (`launches`). */
  calls?: ReadonlyMap<string, ToolPart>;
  /** The calls of the entry it replaced, handed back while every call is the same part. */
  readonly priorCalls?: ReadonlyMap<string, ToolPart>;
}
interface CachedEnds {
  readonly metadata: TranscriptMessage['metadata'];
  readonly ends: readonly TurnCompletion[];
}
interface CachedUnits {
  readonly message: TranscriptMessage;
  readonly units: readonly TurnUnit[];
}

export class TurnCache implements CompletionSources {
  private scope = '';
  private messages = new Map<string, CachedUnits>();
  private turns = new Map<string, CachedTurn>();
  private ends = new Map<string, CachedEnds>();
  private seenMessages = new Set<string>();
  private seenTurns = new Set<string>();
  private seenEnds = new Set<string>();
  /** The model's last linking of ends to launches (`completionsOf`). */
  linked?: Linked;

  begin(scope: TurnScope): void {
    const key = JSON.stringify([scope.rootThreadId, scope.ancestors, [...scope.pendingToolIds].sort()]);
    if (key !== this.scope) {
      this.messages.clear();
      this.turns.clear();
      this.ends.clear();
      this.scope = key;
    }
    this.seenMessages.clear();
    this.seenTurns.clear();
    this.seenEnds.clear();
  }

  completes(message: TranscriptMessage): readonly TurnCompletion[] {
    this.seenEnds.add(message.id);
    const previous = this.ends.get(message.id);
    if (previous && previous.metadata === message.metadata) return previous.ends;
    const ends = completesOf(message);
    this.ends.set(message.id, { metadata: message.metadata, ends });
    return ends;
  }

  /**
   * Read after `turn` ran for every draft of this build: a draft's entry holds its units, kept or rebuilt. A rebuilt
   * turn whose calls are the parts it had (only its text grew) hands back the map it had, so a linking keyed on it
   * holds (`completionsOf`).
   */
  launches(draft: Draft): ReadonlyMap<string, ToolPart> {
    const turn = this.turns.get(draft.key);
    if (turn?.calls) return turn.calls;
    let calls: ReadonlyMap<string, ToolPart> = new Map(
      draft.units.flatMap((units) =>
        units.flatMap(({ part }) => (part.type === 'tool-call' ? [[part.toolCallId, part] as const] : [])),
      ),
    );
    const prior = turn?.priorCalls;
    if (prior && prior.size === calls.size && [...calls].every(([call, part]) => prior.get(call) === part))
      calls = prior;
    if (turn) turn.calls = calls;
    return calls;
  }

  units(message: TranscriptMessage, scope: TurnScope): readonly TurnUnit[] {
    this.seenMessages.add(message.id);
    const previous = this.messages.get(message.id);
    if (
      previous &&
      previous.message.content === message.content &&
      previous.message.status === message.status &&
      previous.message.metadata === message.metadata
    )
      return previous.units;
    const units = this.reuse(previous?.units ?? [], messageUnits(message, scope));
    this.messages.set(message.id, { message, units });
    return units;
  }

  /** A part that kept its object keeps its unit: only the growing one is new. */
  private reuse(before: readonly TurnUnit[], after: readonly TurnUnit[]): readonly TurnUnit[] {
    const known = new Map(before.map((unit) => [unit.key, unit]));
    return after.map((unit) => {
      const prior = known.get(unit.key);
      return prior && prior.index === unit.index && samePart(prior, unit) ? prior : unit;
    });
  }

  turn(
    key: string,
    messages: readonly TranscriptMessage[],
    units: readonly (readonly TurnUnit[])[],
    state: string,
    build: () => Built,
  ): Built {
    this.seenTurns.add(key);
    const previous = this.turns.get(key);
    if (previous && previous.state === state && same(previous.messages, messages) && same(previous.units, units))
      return previous;
    const next = build();
    const slices = new Map(previous?.slices.map((slice) => [slice.messageId, slice]));
    const kept = {
      turn: previous && sameTurn(previous.turn, next.turn) ? previous.turn : next.turn,
      slices: next.slices.map((slice) => {
        const prior = slices.get(slice.messageId);
        return prior && sameSlice(prior, slice) ? prior : slice;
      }),
    };
    this.turns.set(key, { ...kept, messages, units, state, priorCalls: previous?.calls ?? previous?.priorCalls });
    return kept;
  }

  finish(): void {
    for (const key of this.messages.keys()) if (!this.seenMessages.has(key)) this.messages.delete(key);
    for (const key of this.turns.keys()) if (!this.seenTurns.has(key)) this.turns.delete(key);
    for (const key of this.ends.keys()) if (!this.seenEnds.has(key)) this.ends.delete(key);
  }
}

/** `messageUnits` copies each part to stamp its status, so compare what the part is made of. */
function samePart(a: TurnUnit, b: TurnUnit): boolean {
  if (a.presentation?.state !== b.presentation?.state || a.part.status?.type !== b.part.status?.type) return false;
  if (a.stamp !== b.stamp && JSON.stringify(a.stamp) !== JSON.stringify(b.stamp)) return false;
  const left = a.part as unknown as Record<string, unknown>;
  const right = b.part as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  keys.delete('status');
  return [...keys].every((key) => left[key] === right[key]);
}
