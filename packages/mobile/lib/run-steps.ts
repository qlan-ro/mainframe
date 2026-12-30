/** A run as one list of steps, for a screen too narrow for the tree the desktop draws. */
import { formatDuration, previewLine, readResult } from '@qlan-ro/mainframe-client-core/automations/step-result';
import { formatClock } from '@qlan-ro/mainframe-client-core/format-clock';
import { stepLabel } from '@qlan-ro/mainframe-types';
import type {
  ActionCatalogEntry,
  AutomationRunSummary,
  AutomationStep,
  AutomationStepStatus,
  AutomationSummary,
  AutomationTimelineEntry,
} from '@qlan-ro/mainframe-types';

export interface RunStep {
  id: string;
  label: string;
  state: AutomationStepStatus | 'unstarted';
  /** What it gave back, or why it failed. */
  text?: string;
  duration?: string;
  chatId?: string;
}

const BLOCKS: AutomationStep['kind'][] = ['if', 'repeat', 'loop', 'retry', 'parallel'];

function innerSteps(step: AutomationStep): AutomationStep[] {
  if (step.kind === 'if') return [...step.then, ...step.otherwise];
  if (step.kind === 'parallel') return step.branches.flat();
  return step.kind === 'repeat' || step.kind === 'loop' || step.kind === 'retry' ? step.steps : [];
}

const leaves = (steps: AutomationStep[]): AutomationStep[] =>
  steps.flatMap((step) => (BLOCKS.includes(step.kind) ? leaves(innerSteps(step)) : [step]));

/** A step in a loop has a record for each pass: the one that ended the run counts, else the latest. */
function deciding(records: AutomationTimelineEntry[], runError: string | null): AutomationTimelineEntry {
  const fatal = records.find(({ status, error }) => status === 'failed' && error === runError);
  return fatal ?? records.reduce((a, b) => ((b.startedAt ?? 0) >= (a.startedAt ?? 0) ? b : a));
}

function recorded(
  entry: AutomationTimelineEntry,
  step: AutomationStep | undefined,
  catalog: ActionCatalogEntry[],
): RunStep {
  const { lines } = readResult({ entry, step: step ?? null });
  const asks = entry.kind === 'ask_me' && entry.status === 'waiting';
  return {
    id: entry.stepId,
    label: step ? stepLabel(step, catalog) : 'A step deleted since',
    state: entry.status,
    text: asks
      ? 'Waits for your answer in Mainframe on your computer.'
      : (entry.error?.split('\n')[0] ?? previewLine(entry, lines)),
    duration: formatDuration(entry.startedAt, entry.finishedAt) ?? undefined,
    chatId: entry.chatId,
  };
}

/** The steps of the recipe that a run which is over never got to. After an edit nobody can say which. */
function unreached(run: AutomationRunSummary, automation: AutomationSummary, seen: Set<string>): AutomationStep[] {
  if (automation.updatedAt > run.startedAt || run.status === 'succeeded') return [];
  const { steps } = automation.definition;
  const reached = steps.map((step) => leaves([step]).some(({ id }) => seen.has(id))).lastIndexOf(true);
  return steps.slice(reached + 1);
}

export function runSteps(
  run: AutomationRunSummary,
  timeline: AutomationTimelineEntry[],
  automation: AutomationSummary,
  catalog: ActionCatalogEntry[],
): RunStep[] {
  const records = new Map<string, AutomationTimelineEntry[]>();
  for (const entry of timeline) {
    if (!BLOCKS.includes(entry.kind)) records.set(entry.stepId, [...(records.get(entry.stepId) ?? []), entry]);
  }
  const steps = leaves(automation.definition.steps);
  const known = steps.filter(({ id }) => records.has(id));
  const ids = new Set(steps.map(({ id }) => id));
  const deleted = [...records].filter(([id]) => !ids.has(id)).map(([, entries]) => entries);
  return [
    ...known.map((step) => recorded(deciding(records.get(step.id)!, run.error), step, catalog)),
    ...deleted.map((entries) => recorded(deciding(entries, run.error), undefined, catalog)),
    ...unreached(run, automation, new Set(records.keys())).map((step): RunStep => ({
      id: step.id,
      label: stepLabel(step, catalog),
      state: 'unstarted',
    })),
  ];
}

const WORDS: Record<AutomationRunSummary['status'], string> = {
  running: 'Running since',
  waiting: 'Waiting since',
  succeeded: 'Done at',
  failed: 'Failed at',
  cancelled: 'Stopped at',
};

/** "Failed at 02:43", with the day when that was not today. */
export function runMoment({ status, startedAt, finishedAt }: AutomationRunSummary, now: number): string {
  const at = new Date(status === 'running' || status === 'waiting' ? startedAt : (finishedAt ?? startedAt));
  const today = at.toDateString() === new Date(now).toDateString();
  return `${WORDS[status]} ${formatClock(at)}${today ? '' : ` on ${at.toLocaleDateString([], { month: 'short', day: 'numeric' })}`}`;
}
