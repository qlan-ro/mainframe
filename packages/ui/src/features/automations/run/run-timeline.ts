/**
 * run-timeline — turns a run's records into the tree the run view draws.
 *
 * The daemon records leaf steps only. A block (`if`/`repeat`/`loop`/`retry`/
 * `parallel`) never has a record of its own, and a step inside one is recorded
 * as `<stepId>#<index>`, counted from 0, with one `#<index>` per enclosing
 * block (`engine/checkpoint.rs`). An `if` adds no index. So blocks, their
 * passes and their status all come from the automation's own steps.
 *
 * The UI has the current definition, not the one the run started with. Records
 * it cannot place are kept at the end rather than dropped.
 */
import { itemName, repeatItems } from './run-result';
import type { PlannedStep } from './run-plan';
import type {
  ActionCatalogEntry,
  AutomationRunSummary,
  AutomationStep,
  AutomationStepStatus,
  AutomationTimelineEntry,
} from '../contract';
import { findStepById, stepLabel } from '../domain/tokens';
import { innerSteps } from '../editor/confirm-step-loss';
import { VERB_META } from '../editor/verb-meta';

export type BlockStep = Extract<AutomationStep, { kind: 'if' | 'repeat' | 'loop' | 'retry' | 'parallel' }>;

export interface StepNode {
  type: 'step';
  ref: string;
  entry: AutomationTimelineEntry;
  /** Null when the step was deleted since the run. */
  step: AutomationStep | null;
}

export interface NodeGroup {
  key: string;
  label: string;
  item?: string;
  /** What the recipe has here; `suffix` turns a step's id into its record's ref. */
  steps: AutomationStep[];
  suffix: string;
  nodes: RunNode[];
  /** Steps after the recorded ones that have not run. */
  plan?: PlannedStep[];
}

export interface BlockNode {
  type: 'block';
  ref: string;
  step: BlockStep;
  status: AutomationStepStatus;
  groups: NodeGroup[];
  /** How many passes a repeat will have, once its list is known. */
  total?: number;
}

export type RunNode = StepNode | BlockNode;

/** `null` while the entry has no closed start/end (still running or waiting). */
export function formatDuration(startedAt?: number, finishedAt?: number): string | null {
  if (startedAt == null || finishedAt == null) return null;
  const ms = Math.max(0, finishedAt - startedAt);
  if (ms < 1000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 60000) return `${Math.round(ms / 1000)}s`;
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.round((ms % 60000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export const nodeStatus = (node: RunNode): AutomationStepStatus =>
  node.type === 'step' ? node.entry.status : node.status;

/** From the first start to the last finish of everything in `nodes`, or `null` when nothing says. */
export function spanOf(nodes: RunNode[]): string | null {
  const entries = nodes.flatMap(function leaves(node): AutomationTimelineEntry[] {
    return node.type === 'step' ? [node.entry] : node.groups.flatMap((group) => group.nodes.flatMap(leaves));
  });
  const starts = entries.flatMap((e) => e.startedAt ?? []);
  const ends = entries.flatMap((e) => e.finishedAt ?? []);
  return starts.length && ends.length ? formatDuration(Math.min(...starts), Math.max(...ends)) : null;
}

export const isKeptGoing = (node: RunNode): boolean => nodeStatus(node) === 'failed' && node.step?.keepGoing === true;

export const isFatal = (node: RunNode): boolean => nodeStatus(node) === 'failed' && !isKeptGoing(node);

export function nodeLabel(node: RunNode, catalog: ActionCatalogEntry[]): string {
  if (node.type === 'block') {
    const progress = blockProgress(node);
    return stepLabel(node.step, catalog) + (progress ? ` · ${progress}` : '');
  }
  return node.step ? stepLabel(node.step, catalog) : VERB_META[node.entry.kind].label;
}

const lastOf = (groups: NodeGroup[]): NodeGroup => groups[groups.length - 1]!;

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function blockProgress({ step, status, groups, total }: BlockNode): string | null {
  const live = status === 'running' || status === 'waiting';
  switch (step.kind) {
    case 'if':
      return null;
    case 'parallel':
      return counted(step.branches.length, 'branch', 'branches');
    case 'retry':
      return live ? lastOf(groups).label : counted(groups.length, 'attempt', 'attempts');
    case 'repeat':
    case 'loop': {
      const concurrent = step.kind === 'repeat' && (step.concurrency ?? 1) > 1;
      if (!live || concurrent) return counted(groups.length, 'pass', 'passes');
      return lastOf(groups).label + (total ? ` of ${total}` : '');
    }
  }
}

export const isBlock = (step: AutomationStep): step is BlockStep => VERB_META[step.kind].block === true;

const descendants = (step: AutomationStep): AutomationStep[] =>
  innerSteps(step).flatMap((child) => [child, ...descendants(child)]);

function blockStatus(step: BlockStep, groups: NodeGroup[], runIsLive: boolean): AutomationStepStatus {
  const nodes = groups.flatMap((group) => group.nodes);
  if (nodes.some((node) => nodeStatus(node) === 'waiting')) return 'waiting';
  if (nodes.some((node) => nodeStatus(node) === 'running')) return 'running';
  if (step.kind === 'retry') {
    if (!lastOf(groups).nodes.some(isFatal)) return 'succeeded';
    return runIsLive && groups.length < step.maxAttempts ? 'running' : 'failed';
  }
  if (nodes.some(isFatal)) return 'failed';
  // The daemon fails a loop that uses up its passes and records that nowhere. A
  // break also ends a loop unrecorded, so a body that has one proves nothing.
  const usedUp = step.kind === 'loop' && groups.length === step.maxIterations;
  if (usedUp && !runIsLive && !descendants(step).some((inner) => inner.kind === 'break')) return 'failed';
  return 'succeeded';
}

class TreeBuilder {
  private readonly entries = new Map<string, AutomationTimelineEntry>();
  private readonly suffixes = new Map<string, string[]>();

  constructor(
    private readonly timeline: AutomationTimelineEntry[],
    private readonly runIsLive: boolean,
  ) {
    for (const entry of timeline) {
      this.entries.set(entry.stepRef, entry);
      const suffix = entry.stepRef.slice(entry.stepId.length);
      this.suffixes.set(entry.stepId, [...(this.suffixes.get(entry.stepId) ?? []), suffix]);
    }
  }

  build(steps: AutomationStep[], suffix = ''): RunNode[] {
    return steps.flatMap((step): RunNode[] => {
      const ref = step.id + suffix;
      if (isBlock(step)) {
        const items = step.kind === 'repeat' ? this.items(step, suffix) : undefined;
        const groups = this.groups(step, suffix, items).filter((group) => group.nodes.length > 0);
        if (groups.length === 0) return [];
        const status = blockStatus(step, groups, this.runIsLive);
        return [{ type: 'block', ref, step, groups, status, total: items?.length }];
      }
      const entry = this.entries.get(ref);
      if (!entry) return [];
      this.entries.delete(ref);
      return [{ type: 'step', ref, entry, step }];
    });
  }

  /** Records no step claimed, oldest first. */
  unplaced(steps: AutomationStep[]): StepNode[] {
    return [...this.entries.values()]
      .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
      .map((entry) => ({ type: 'step', ref: entry.stepRef, entry, step: findStepById(steps, entry.stepId) }));
  }

  private groups(step: BlockStep, suffix: string, items?: unknown[]): NodeGroup[] {
    if (step.kind === 'if') {
      return [
        { key: 'then', label: 'Then', ...this.list(step.then, suffix) },
        { key: 'otherwise', label: 'Otherwise', ...this.list(step.otherwise, suffix) },
      ];
    }
    const word = step.kind === 'parallel' ? 'Branch' : step.kind === 'retry' ? 'Attempt' : 'Pass';
    return this.passes(step, suffix).map((index) => ({
      key: String(index + 1),
      item: itemName(items?.[index]),
      label: `${word} ${index + 1}`,
      ...this.list(step.kind === 'parallel' ? (step.branches[index] ?? []) : step.steps, `${suffix}#${index}`),
    }));
  }

  private list(steps: AutomationStep[], suffix: string) {
    return { steps, suffix, nodes: this.build(steps, suffix) };
  }

  private items(step: Extract<BlockStep, { kind: 'repeat' }>, suffix: string) {
    const { stepId, output, field } = step.items;
    const source =
      this.timeline.find((e) => e.stepRef === stepId + suffix) ?? this.timeline.find((e) => e.stepRef === stepId);
    return repeatItems(source?.outputPreview, output, field);
  }

  private passes(step: BlockStep, suffix: string): number[] {
    const prefix = `${suffix}#`;
    const found = new Set<number>();
    for (const inner of descendants(step)) {
      for (const own of this.suffixes.get(inner.id) ?? []) {
        if (own.startsWith(prefix)) found.add(Number.parseInt(own.slice(prefix.length), 10));
      }
    }
    return [...found].sort((a, b) => a - b);
  }
}

export function buildRunTree(
  steps: AutomationStep[],
  timeline: AutomationTimelineEntry[],
  runStatus: AutomationRunSummary['status'],
): RunNode[] {
  const builder = new TreeBuilder(timeline, runStatus === 'running' || runStatus === 'waiting');
  const placed = builder.build(steps);
  return [...placed, ...builder.unplaced(steps)];
}
