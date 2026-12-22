/**
 * The steps one message draws, out of its turn's steps grouped across messages (`groupTurnSteps`): a run of calls
 * that began in an earlier message is that message's to draw. On the plain list only; the virtualized list keeps
 * each run inside its message.
 *
 * The turn is grouped once per model, whichever of its slices asks first. A slice re-renders only when its own
 * steps changed: the array it got before is handed back while every step and unit in it is the same object.
 */
import {
  groupTurnSteps,
  canShowToolProgress,
  type Step,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { resolveToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import { endedIn } from './slice-late-results';
import { inlinePreviewReference } from './inline-preview-reference';
import type { MessageSlice, TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { useTranscriptScroll } from '../../thread/transcript-scroll-context';
import { useTranscriptScope } from './transcript-scope';
import { useTurnSelector, type TurnContextValue } from './turn-context';

interface Grouped {
  readonly across: boolean;
  readonly pending: ReadonlySet<string>;
  readonly background: ReadonlyMap<string, number>;
  readonly open: boolean;
  readonly keepExpanded: boolean;
  readonly steps: ReadonlyMap<string, readonly Step[]>;
}

const NO_STEPS: readonly Step[] = [];
const turnSlices = new WeakMap<TurnModel, Map<string, MessageSlice[]>>();
const grouped = new WeakMap<TurnModel, Map<string, Grouped>>();
const lastSteps = new WeakMap<MessageSlice, readonly Step[]>();

/** Each turn's slices in message order, indexed once per model. */
export function slicesOf(model: TurnModel, turnKey: string): readonly MessageSlice[] {
  let index = turnSlices.get(model);
  if (!index) {
    index = new Map();
    for (const slice of model.slices.values()) {
      const list = index.get(slice.turnKey);
      if (list) list.push(slice);
      else index.set(slice.turnKey, [slice]);
    }
    turnSlices.set(model, index);
  }
  return index.get(turnKey) ?? [];
}

function turnSteps(
  value: TurnContextValue,
  turnKey: string,
  pending: ReadonlySet<string>,
  across: boolean,
): Grouped['steps'] {
  const { model, children } = value;
  const open = model.turns.get(turnKey)?.running === true;
  const keepExpanded = value.expandSteps(turnKey);
  const turns = grouped.get(model) ?? new Map<string, Grouped>();
  grouped.set(model, turns);
  const known = turns.get(turnKey);
  const { background } = children;
  if (
    known &&
    known.across === across &&
    known.pending === pending &&
    known.background === background &&
    known.open === open &&
    known.keepExpanded === keepExpanded
  )
    return known.steps;
  const steps = groupTurnSteps(slicesOf(model, turnKey), { pending, background, open, keepExpanded }, across);
  turns.set(turnKey, { across, pending, background, open, keepExpanded, steps });
  return steps;
}

function sameStep(a: Step, b: Step): boolean {
  if (a.type !== b.type || a.key !== b.key) return false;
  if (a.type === 'single') return b.type === 'single' && a.unit === b.unit;
  if (b.type !== 'group' || a.live !== b.live || a.units.length !== b.units.length) return false;
  return a.units.every((unit, index) => unit === b.units[index]);
}

export function useSliceSteps(slice: MessageSlice): readonly Step[] {
  const { pendingToolIds } = useTranscriptScope();
  // Only the plain list carries a run across messages (see `groupTurnSteps`).
  const across = useTranscriptScroll()?.owned === true;
  return useTurnSelector((value) => {
    const next = turnSteps(value, slice.turnKey, pendingToolIds, across).get(slice.messageId) ?? NO_STEPS;
    const before = lastSteps.get(slice);
    if (before && before.length === next.length && before.every((step, index) => sameStep(step, next[index]!)))
      return before;
    lastSteps.set(slice, next);
    return next;
  }, NO_STEPS);
}

export function useTailStep(): Step | undefined {
  const { pendingToolIds } = useTranscriptScope();
  return useTurnSelector((value) => {
    const key = value.model.runningKey;
    if (key === undefined) return undefined;
    let tail: Step | undefined;
    const grouped = turnSteps(value, key, pendingToolIds, true);
    for (const slice of slicesOf(value.model, key)) {
      if (slice.opens || slice.hiddenPromptEvent) tail = undefined;
      const steps = grouped.get(slice.messageId);
      const last = steps?.[steps.length - 1];
      if (last) tail = endedIn(value.model, key, [last]) ? undefined : last;
    }
    if (tail?.type === 'group') return tail.live ? tail : undefined;
    const part = tail?.unit.part;
    if (
      part?.type === 'tool-call' &&
      toolKind(part.toolName) === 'html-preview' &&
      inlinePreviewReference(part, resolveToolStatus(part, pendingToolIds))
    )
      return undefined;
    if (
      tail &&
      canShowToolProgress(tail.unit, { pending: pendingToolIds, background: value.children.background, open: true })
    )
      return tail;
    return undefined;
  }, undefined);
}
