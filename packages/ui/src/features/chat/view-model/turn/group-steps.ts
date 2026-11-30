/** Folds a run of consecutive tool calls into one step. Pure. */
import { isChildWork, isMarkerTool, toolKind } from './tool-kind';
import { resolveToolStatus } from './tool-status';
import { runsInBackground } from './tool-values';
import type { TurnUnit } from './types';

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
  readonly background?: ReadonlySet<string>;
  /** The work is still going: a call in progress joins its run, so the row that stands for it counts up in place. */
  readonly open?: boolean;
  /** Every step stays a row. */
  readonly keepExpanded?: boolean;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * A call that is over, whether it went well or failed (the row that stands for the run counts its failures), or
 * one in progress while the work is. Anything else ends a run: text, a thought, a picture, an event pill, a call
 * that waits on the viewer or that they declined or stopped, one with no outcome in work that is over, and the
 * calls with a row of their own kind (child work and artifacts).
 *
 * A command that returned while its work goes on (`runsInBackground`) keeps its row. The list of running work alone
 * does not say that: it names every command in progress, and the one the agent waits on is an ordinary step.
 */
function joins({ part }: TurnUnit, { pending, background = NONE, open = false }: Grouping): boolean {
  if (part.type !== 'tool-call' || isMarkerTool(part.toolName) || isChildWork(part.toolName)) return false;
  if (toolKind(part.toolName) === 'artifact') return false;
  if (background.has(part.toolCallId) && runsInBackground(part)) return false;
  const status = resolveToolStatus(part, pending);
  return status === 'success' || status === 'failed' || (open && status === 'running');
}

export function groupSteps(units: readonly TurnUnit[], grouping: Grouping): Step[] {
  const { open = false, keepExpanded = false } = grouping;
  const steps: Step[] = [];
  let run: TurnUnit[] = [];
  const flush = (last = false) => {
    if (!keepExpanded && run.length >= GROUP_MIN)
      steps.push({ type: 'group', key: run[0]!.key, units: run, live: last && open });
    else for (const unit of run) steps.push({ type: 'single', key: unit.key, unit });
    run = [];
  };
  for (const unit of units) {
    if (joins(unit, grouping)) {
      run.push(unit);
      continue;
    }
    flush();
    steps.push({ type: 'single', key: unit.key, unit });
  }
  flush(true);
  return steps;
}
