/** Folds a run of consecutive tool calls into one step. Pure. */
import { isChildWork, isMarkerTool, toolKind, type ToolKind } from './tool-kind';
import { resolveToolStatus } from './tool-status';
import { runsInBackground } from './tool-values';
import type { MessageSlice, TurnUnit } from './types';

/** A call by itself reads faster as its own row. */
export const GROUP_MIN = 2;

export interface SingleStep {
  readonly type: 'single';
  readonly key: string;
  readonly unit: TurnUnit;
}
export interface GroupStep {
  readonly type: 'group';
  readonly key: string;
  readonly units: readonly TurnUnit[];
  /** The last run of work that still goes: the next call joins it. */
  readonly live: boolean;
}

export type Step = SingleStep | GroupStep;

export interface Grouping {
  /** Calls a request of the thread's still waits on. */
  readonly pending: ReadonlySet<string>;
  /** Calls the list of running work names: a command among them that has returned stays a row, where its clock shows. */
  readonly background?: { has(toolCallId: string): boolean };
  /** The work is still going: a call in progress joins its run, so the row that stands for it counts up in place. */
  readonly open?: boolean;
  /** Every step stays a row. */
  readonly keepExpanded?: boolean;
  /** These are not the work's last steps (more of it follows them): no run here takes another call. Left out: they are. */
  readonly tail?: boolean;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * A call that is over, whether it went well, failed or was denied (the row that stands for the run counts its
 * failures and denials), or one in progress while the work is. Anything else ends a run: text, a thought, a picture,
 * an event pill, a call that waits on the viewer or that was stopped, one with no outcome in work that is over, and the
 * calls with a row of their own kind (child work, artifacts, private drafts, HTML previews and shown results).
 *
 * A command that returned while its work goes on (`runsInBackground`) keeps its row. The list of running work alone
 * does not say that: it names every command in progress, and the one the agent waits on is an ordinary step.
 */
const OWN_ROWS: ReadonlySet<ToolKind> = new Set(['artifact', 'html-preview', 'artifact-draft', 'shown-result']);

export function canGroupTool({ part }: TurnUnit, { pending, background = NONE, open = false }: Grouping): boolean {
  return (
    part.type === 'tool-call' &&
    !OWN_ROWS.has(toolKind(part.toolName)) &&
    canShowToolProgress({ part }, { pending, background, open })
  );
}

export function canShowToolProgress(
  { part }: Pick<TurnUnit, 'part'>,
  { pending, background = NONE, open = false }: Grouping,
): boolean {
  if (part.type !== 'tool-call' || isMarkerTool(part.toolName) || isChildWork(part.toolName)) return false;
  if (background.has(part.toolCallId) && runsInBackground(part)) return false;
  const status = resolveToolStatus(part, pending);
  return status === 'success' || status === 'failed' || status === 'denied' || (open && status === 'running');
}

export function groupSteps(units: readonly TurnUnit[], grouping: Grouping): Step[] {
  const { open = false, keepExpanded = false, tail = true } = grouping;
  const steps: Step[] = [];
  let run: TurnUnit[] = [];
  const flush = (last = false) => {
    if (!keepExpanded && run.length >= GROUP_MIN)
      steps.push({ type: 'group', key: run[0]!.key, units: run, live: last && open && tail });
    else for (const unit of run) steps.push({ type: 'single', key: unit.key, unit });
    run = [];
  };
  for (const unit of units) {
    if (canGroupTool(unit, grouping)) {
      run.push(unit);
      continue;
    }
    flush();
    steps.push({ type: 'single', key: unit.key, unit });
  }
  flush(true);
  return steps;
}

/** A message's units in the order it wrote them. */
const sliceUnits = (slice: MessageSlice): TurnUnit[] =>
  [...slice.work, ...slice.markers, ...slice.answer].sort((a, b) => a.index - b.index);

/**
 * A turn's steps across its messages. A run of calls goes on from one message into the next when nothing is drawn
 * between them (`MessageSlice.follows`), and each step belongs to the message its first unit is in: that message's
 * row draws it, and a later message draws nothing for the calls a run before it took.
 *
 * `across` false keeps every run inside its message: the virtualized list mounts a call's own message for a jump,
 * and would not find a row that an earlier message, not mounted, draws.
 */
export function groupTurnSteps(
  slices: readonly MessageSlice[],
  grouping: Grouping,
  across = true,
): Map<string, Step[]> {
  const byMessage = new Map<string, Step[]>(slices.map((slice) => [slice.messageId, []]));
  const stretches: MessageSlice[][] = [];
  for (const slice of slices) {
    if (across && slice.follows && stretches.length) stretches[stretches.length - 1]!.push(slice);
    else stretches.push([slice]);
  }
  stretches.forEach((stretch, index) => {
    const tail = index === stretches.length - 1 && grouping.tail !== false;
    for (const step of groupSteps(stretch.flatMap(sliceUnits), { ...grouping, tail })) {
      const first = step.type === 'group' ? step.units[0]! : step.unit;
      byMessage.get(first.messageId)?.push(step);
    }
  });
  return byMessage;
}
