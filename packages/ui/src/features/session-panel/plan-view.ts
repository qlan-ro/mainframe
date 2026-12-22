/**
 * plan-view — the session's step list → the Plan section's steps. Each step's
 * state is its own: agents finish steps out of order.
 */
import {
  MAINFRAME_META_NAMESPACE,
  PlanEntryMetaSchema,
  type PlanContent,
  type PlanEntry,
} from '@qlan-ro/mainframe-types';

/** `next` is the first pending step while nothing is in progress. */
export type PlanStepState = 'done' | 'running' | 'next' | 'todo';

export interface PlanStep {
  text: string;
  state: PlanStepState;
}

export interface PlanView {
  steps: PlanStep[];
  done: number;
}

type ItemsPlan = Extract<PlanContent, { type: 'items' }>;

const isItems = (plan: PlanContent): plan is ItemsPlan => plan.type === 'items';

/** The latest step list. A Markdown proposal shows on its own gate card instead. */
export function stepList(plans: readonly PlanContent[] | undefined): readonly PlanEntry[] {
  const lists = plans?.filter(isItems) ?? [];
  return lists[lists.length - 1]?.entries ?? [];
}

function runningText(entry: PlanEntry): string {
  const meta = PlanEntryMetaSchema.safeParse(entry._meta?.[MAINFRAME_META_NAMESPACE]);
  return (meta.success && meta.data.activeForm) || entry.content;
}

export function planSteps(entries: readonly PlanEntry[]): PlanView {
  const running = entries.some((entry) => entry.status === 'in_progress');
  const next = running ? -1 : entries.findIndex((entry) => entry.status === 'pending');
  const steps = entries.map((entry, index): PlanStep => {
    if (entry.status === 'completed') return { text: entry.content, state: 'done' };
    if (entry.status === 'in_progress') return { text: runningText(entry), state: 'running' };
    return { text: entry.content, state: index === next ? 'next' : 'todo' };
  });
  return { steps, done: steps.filter((step) => step.state === 'done').length };
}
