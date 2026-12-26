import { useState } from 'react';
import type { AutomationStep } from '../contract';
import { stepLabel } from '../domain/tokens';
import {
  isKeptGoing,
  nodeLabel,
  nodeStatus,
  spanOf,
  type BlockNode,
  type NodeGroup,
  type RunNode,
} from './run-timeline';
import { RunRow } from './RunRow';
import { RunStepRow, rowState, type RunRowContext } from './RunStepRow';
import type { RowState } from './status-meta';

const childrenOf = (node: BlockNode) => node.groups.flatMap((group) => group.nodes);

export function stateOf(node: RunNode, context: RunRowContext): RowState {
  if (node.type === 'step') return rowState(node.entry, context.waitingChats);
  if (node.status !== 'waiting' && node.status !== 'running') return node.status;
  const states = childrenOf(node).map((n) => stateOf(n, context));
  if (states.includes('attention')) return 'attention';
  return states.includes('running') ? 'running' : node.status;
}

/** The agent session that waits for an answer in this step or block, if it is not the run's own question. */
export function askingChat(node: RunNode, context: RunRowContext): string | undefined {
  if (stateOf(node, context) !== 'attention') return;
  if (node.type === 'step') return node.entry.chatId ?? undefined;
  const asking = childrenOf(node).find((n) => stateOf(n, context) === 'attention');
  return asking && askingChat(asking, context);
}

function failed(node: RunNode): boolean {
  return nodeStatus(node) === 'failed' || (node.type === 'block' && childrenOf(node).some(failed));
}

const isDone = ({ nodes }: NodeGroup) =>
  nodes.every((n) => !failed(n) && ['succeeded', 'skipped'].includes(nodeStatus(n)));

const placeOf = ({ label, item }: NodeGroup) => label + (item ? ` · ${item}` : '');

function Duration({ nodes }: { nodes: RunNode[] }) {
  const span = spanOf(nodes);
  return span && <span className="text-muted-foreground tabular-nums">{span}</span>;
}

interface GroupProps {
  id: string;
  group: NodeGroup;
  context: RunRowContext;
}

function Group({ id, group, context }: GroupProps) {
  const [expanded, setExpanded] = useState(false);
  const label = placeOf(group);
  const fold = group.nodes.length > 1 && isDone(group);
  return (
    <div data-testid={id} role="group" aria-label={label}>
      {fold && (
        <RunRow
          status="succeeded"
          label={label}
          testId={id + '-summary'}
          open={expanded}
          toggle={() => setExpanded(!expanded)}
          trailing={<Duration nodes={group.nodes} />}
        />
      )}
      {(!fold || expanded) && <RunNodes nodes={group.nodes} context={context} place={fold ? undefined : label} />}
    </div>
  );
}

/** Finished passes behind one row. The one at work and any that failed stand on their own. */
function DonePasses({ id, groups, context }: { id: string; groups: NodeGroup[]; context: RunRowContext }) {
  const [open, setOpen] = useState(false);
  return (
    <RunRow
      status="succeeded"
      label={`${groups.length} passes done`}
      testId={`${id}-done`}
      open={open}
      toggle={() => setOpen(!open)}
      trailing={<Duration nodes={groups.flatMap((g) => g.nodes)} />}
    >
      {open && groups.map((g) => <Group key={g.key} group={g} context={context} id={`${id}-group-${g.key}`} />)}
    </RunRow>
  );
}

interface BlockRowProps {
  node: BlockNode;
  context: RunRowContext;
  place?: string;
}

function BlockRow({ node, context, place }: BlockRowProps) {
  const [open, setOpen] = useState(false);
  const { step, groups } = node;
  const id = `automations-run-step-${node.ref}`;
  const passes = step.kind === 'repeat' || step.kind === 'loop';
  const over = passes && node.status === 'succeeded' && groups.every(isDone);
  const done = passes && !over ? groups.filter(isDone) : [];
  const folded = done.length > 1 ? done : [];
  return (
    <RunRow
      testId={id}
      status={stateOf(node, context)}
      agentId={askingChat(node, context)}
      label={(place ? `${place} · ` : '') + nodeLabel(node, context.catalog)}
      keptGoing={isKeptGoing(node)}
      open={over ? open : undefined}
      toggle={over ? () => setOpen(!open) : undefined}
      trailing={over && <Duration nodes={[node]} />}
    >
      {folded.length > 0 && <DonePasses id={id} groups={folded} context={context} />}
      {(!over || open) &&
        groups
          .filter((group) => !folded.includes(group))
          .map((group) => <Group key={group.key} group={group} context={context} id={`${id}-group-${group.key}`} />)}
    </RunRow>
  );
}

interface Props {
  nodes: RunNode[];
  context: RunRowContext;
  /** The pass or branch these belong to. */
  place?: string;
  /** Steps that have not started yet. */
  plan?: AutomationStep[];
}

export function RunNodes({ nodes, context, place, plan = [] }: Props) {
  const recorded = new Set(nodes.map((n) => n.ref));
  return (
    <>
      {nodes.map((node) =>
        node.type === 'step' ? (
          <RunStepRow key={node.ref} node={node} context={context} place={place} />
        ) : (
          <BlockRow key={node.ref} node={node} context={context} place={place} />
        ),
      )}
      {plan
        .filter((step) => !recorded.has(step.id))
        .map((step) => (
          <RunRow
            key={step.id}
            status="upcoming"
            label={stepLabel(step, context.catalog)}
            testId={`automations-run-upcoming-${step.id}`}
          />
        ))}
    </>
  );
}
