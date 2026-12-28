/** What decides a block, in a few words: its condition, its list or its limit. */
import type { ActionCatalogEntry, AutomationStep } from '../contract';
import { stepProduces, type TokenDescriptor } from '../domain/tokens';
import { ConditionSummary, TokenRefChip, type LeafStep } from './StepSummary';

export type BlockStep = Exclude<AutomationStep, LeafStep>;

export interface BlockSummaryProps {
  step: BlockStep;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  /** Cuts it off at the end of the line instead of wrapping it. */
  oneLine?: boolean;
  /** Leaves out what is missing, for a block that says so itself. */
  hideEmpty?: boolean;
}

const times = (count: number) => `${count} time${count === 1 ? '' : 's'}`;

export function BlockSummary({ step, tokens, catalog, oneLine, hideEmpty }: BlockSummaryProps) {
  switch (step.kind) {
    case 'if':
      return <ConditionSummary conditions={step.conditions} match={step.match} tokens={tokens} oneLine={oneLine} />;
    case 'loop': {
      const limit = `at most ${times(step.maxIterations)}`;
      if (hideEmpty && step.conditions.length === 0)
        return <span className="text-xs text-muted-foreground">{limit}</span>;
      // A loop's condition reads what the pass before it produced.
      const own = step.steps.flatMap((inner) => stepProduces(inner, catalog));
      return (
        <ConditionSummary
          lead={step.mode}
          conditions={step.conditions}
          match={step.match}
          tokens={[...tokens, ...own]}
          tail={limit}
          oneLine={oneLine}
        />
      );
    }
    case 'repeat':
      return (
        <span className="inline-flex max-w-full flex-wrap items-center gap-1 text-xs text-muted-foreground">
          For each item in <TokenRefChip tokens={tokens} tokenRef={step.items} />
        </span>
      );
    case 'retry':
      return <span className="text-xs text-muted-foreground">Tried up to {times(step.maxAttempts)}</span>;
    case 'parallel':
      return <span className="text-xs text-muted-foreground">{step.branches.length} branches running at once</span>;
  }
}
