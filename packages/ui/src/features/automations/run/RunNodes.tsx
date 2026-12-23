/** RunNodes — a list of run rows. A block's row holds its passes, attempts, branches or taken arm, each a list of its own. */
import { cn } from '@/lib/utils';
import { VERB_META } from '../editor/verb-meta';
import { RunRow } from './RunRow';
import { RunStepRow, type RunRowContext } from './RunStepRow';
import { isKeptGoing, nodeLabel, type BlockNode, type RunNode } from './run-timeline';

function RunBlockRow({
  node,
  context,
  nested,
  isLast,
}: {
  node: BlockNode;
  context: RunRowContext;
  nested: boolean;
  isLast: boolean;
}) {
  const testId = `automations-run-step-${node.ref}`;
  return (
    <RunRow
      testId={testId}
      kind={node.step.kind}
      status={node.status}
      label={nodeLabel(node, context.catalog)}
      keptGoing={isKeptGoing(node)}
      nested={nested}
      isLast={isLast}
    >
      <div className={cn('mt-1 flex flex-col gap-2.5 border-l-2 pl-[12px]', VERB_META[node.step.kind].borderClass)}>
        {node.groups.map((group) => (
          <div key={group.key} data-testid={`${testId}-group-${group.key}`} className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">{group.label}</span>
            <RunNodes nodes={group.nodes} context={context} nested />
          </div>
        ))}
      </div>
    </RunRow>
  );
}

export interface RunNodesProps {
  nodes: RunNode[];
  context: RunRowContext;
  nested?: boolean;
  /** Applies to this list's own steps, not to the ones inside its blocks. */
  defaultOpen?: boolean;
}

export function RunNodes({ nodes, context, nested = false, defaultOpen }: RunNodesProps) {
  return nodes.map((node, i) => {
    const shared = { context, nested, isLast: i === nodes.length - 1 };
    return node.type === 'block' ? (
      <RunBlockRow key={node.ref} node={node} {...shared} />
    ) : (
      <RunStepRow key={node.ref} node={node} defaultOpen={defaultOpen} {...shared} />
    );
  });
}
