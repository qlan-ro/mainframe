/** The steps a run has not reached, placed after the ones it recorded. */
import type { AutomationStep } from '../contract';
import { isFatal, nodeStatus, type BlockStep, type NodeGroup, type RunNode } from './run-timeline';

export interface PlannedStep {
  ref: string;
  step: AutomationStep;
  /** `unstarted` when the run, or this pass of it, is over. */
  state: 'upcoming' | 'unstarted';
}

const isMoving = (node: RunNode) => ['running', 'waiting'].includes(nodeStatus(node));

const runsAtOnce = (step: BlockStep) =>
  step.kind === 'parallel' || (step.kind === 'repeat' && (step.concurrency ?? 1) > 1);

/** An unrecorded step before the last recorded one is a condition that did not hold, so only later steps count. */
function rest({ steps, suffix, nodes }: NodeGroup, state: PlannedStep['state']): PlannedStep[] {
  const recorded = new Set(nodes.map((node) => node.ref));
  const last = Math.max(-1, ...steps.map(({ id }, i) => (recorded.has(id + suffix) ? i : -1)));
  return steps.slice(last + 1).map((step) => ({ ref: step.id + suffix, step, state }));
}

function planNode(node: RunNode, live: boolean, current: boolean): RunNode {
  if (node.type === 'step') return node;
  const lastGroup = node.groups.length - 1;
  const groups = node.groups.map((group, i) =>
    runsAtOnce(node.step) || i === lastGroup ? planGroup(group, live, current) : group,
  );
  return { ...node, groups };
}

/** `current` marks the place the run got to, which has no status of its own between two steps. */
export function planGroup(group: NodeGroup, live: boolean, current: boolean): NodeGroup {
  const { nodes } = group;
  const ended = nodes.some(isFatal);
  const goesOn = live && !ended;
  const reached = current || ended || nodes.some(isMoving);
  return {
    ...group,
    nodes: nodes.map((node, i) => planNode(node, goesOn, reached && i === nodes.length - 1)),
    plan: reached ? rest(group, goesOn ? 'upcoming' : 'unstarted') : undefined,
  };
}
