/** Folds a run of consecutive tool calls into one step. Pure. */
import { isChildWork, isMarkerTool, toolKind } from './tool-kind';
import { resolveToolStatus } from './tool-status';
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
}

export type Step = SingleStep | GroupStep;

export interface Grouping {
  /** Calls a request of the thread's still waits on. */
  readonly pending: ReadonlySet<string>;
  /** Calls whose background command still runs: each stays a row, where its clock shows. */
  readonly background?: ReadonlySet<string>;
  /**
   * The turn may still add to these steps, so its last run stays as rows until
   * something follows it, rather than folding under the viewer's eyes.
   */
  readonly open?: boolean;
  /** Every step stays a row. */
  readonly keepExpanded?: boolean;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * A call that is over and went well. Anything else ends a run: text, a thought, a picture, an event pill, a call
 * that failed, runs or waits, and the calls with a row of their own kind (child work and artifacts).
 */
function joins({ part }: TurnUnit, { pending, background = NONE }: Grouping): boolean {
  return (
    part.type === 'tool-call' &&
    !isMarkerTool(part.toolName) &&
    !isChildWork(part.toolName) &&
    toolKind(part.toolName) !== 'artifact' &&
    !background.has(part.toolCallId) &&
    resolveToolStatus(part, pending) === 'success'
  );
}

export function groupSteps(units: readonly TurnUnit[], grouping: Grouping): Step[] {
  const { open = false, keepExpanded = false } = grouping;
  const steps: Step[] = [];
  let run: TurnUnit[] = [];
  const flush = (last: boolean) => {
    if (!keepExpanded && run.length >= GROUP_MIN && !(last && open))
      steps.push({ type: 'group', key: run[0]!.key, units: run });
    else for (const unit of run) steps.push({ type: 'single', key: unit.key, unit });
    run = [];
  };
  for (const unit of units) {
    if (joins(unit, grouping)) {
      run.push(unit);
      continue;
    }
    flush(false);
    steps.push({ type: 'single', key: unit.key, unit });
  }
  flush(true);
  return steps;
}
