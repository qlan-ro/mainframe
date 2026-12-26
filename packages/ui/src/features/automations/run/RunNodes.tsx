import { useState } from 'react';
import { stepLabel } from '../domain/tokens';
import type { AutomationStep } from '../contract';
import { RunRow } from './RunRow';
import { RunStepRow, rowState, type RunRowContext } from './RunStepRow';
import { nodeLabel, isKeptGoing, nodeStatus, type RunNode, type NodeGroup } from './run-timeline';
import type { RowState } from './status-meta';

export function stateOf(node: RunNode, context: RunRowContext): RowState {
  if (node.type === 'step') return rowState(node.entry, context.waitingChats);
  if (node.status !== 'waiting' && node.status !== 'running') return node.status;
  const states = node.groups.flatMap((g) => g.nodes.map((n) => stateOf(n, context)));
  if (states.includes('attention')) return 'attention';
  return states.includes('running') ? 'running' : node.status;
}

function failed(node: RunNode): boolean {
  return nodeStatus(node) === 'failed' || (node.type === 'block' && node.groups.some((g) => g.nodes.some(failed)));
}

function Group({ id, group, context }: { id: string; group: NodeGroup; context: RunRowContext }) {
  const [expanded, setExpanded] = useState(false);
  const label = group.label + (group.item ? ' · ' + group.item : '');
  const single = group.nodes.length === 1;
  const fold = !single && group.nodes.every((n) => !failed(n) && ['succeeded', 'skipped'].includes(nodeStatus(n)));
  return (
    <div data-testid={id} role="group" aria-label={label}>
      {fold && (
        <RunRow
          status="succeeded"
          label={label}
          testId={id + '-summary'}
          open={expanded}
          toggle={() => setExpanded(!expanded)}
        />
      )}
      {(!fold || expanded) && <RunNodes nodes={group.nodes} context={context} prefix={fold ? '' : label + ' · '} />}
    </div>
  );
}

interface Props {
  nodes: RunNode[];
  context: RunRowContext;
  prefix?: string;
  plan?: AutomationStep[];
}
export function RunNodes({ nodes, context, prefix = '', plan }: Props) {
  const recorded = new Set(nodes.map((n) => n.ref));
  return (
    <>
      {nodes.map((node) => {
        if (node.type === 'step') return <RunStepRow key={node.ref} node={node} context={context} prefix={prefix} />;
        const id = `automations-run-step-${node.ref}`;
        return (
          <RunRow
            key={node.ref}
            testId={id}
            status={stateOf(node, context)}
            label={prefix + nodeLabel(node, context.catalog)}
            keptGoing={isKeptGoing(node)}
          >
            {node.groups.map((group) => (
              <Group key={group.key} group={group} context={context} id={`${id}-group-${group.key}`} />
            ))}
          </RunRow>
        );
      })}
      {plan
        ?.filter((step) => !recorded.has(step.id))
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
