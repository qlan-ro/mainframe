/** StepOutline — an automation's steps, read-only: each one's summary, and for a block what decides it and the steps inside. */
import { cn } from '@/lib/utils';
import type { ActionCatalogEntry, AutomationDefinition, AutomationStep } from '../contract';
import { scopeAt, stepProduces, type TokenDescriptor } from '../domain/tokens';
import { ConditionSummary, StepSummary, TokenRefChip, type LeafStep } from '../editor/StepSummary';
import { VERB_META } from '../editor/verb-meta';

type BlockStep = Exclude<AutomationStep, LeafStep>;

interface OutlineContext {
  definition: AutomationDefinition;
  catalog: ActionCatalogEntry[];
}

const isBlock = (step: AutomationStep): step is BlockStep => VERB_META[step.kind].block === true;

const times = (count: number) => `${count} time${count === 1 ? '' : 's'}`;

function BlockRule({
  step,
  tokens,
  catalog,
}: {
  step: BlockStep;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
}) {
  switch (step.kind) {
    case 'if':
      return <ConditionSummary conditions={step.conditions} match={step.match} tokens={tokens} />;
    case 'loop': {
      // A loop's condition reads what the pass before it produced.
      const own = step.steps.flatMap((inner) => stepProduces(inner, catalog));
      return (
        <ConditionSummary
          lead={step.mode}
          conditions={step.conditions}
          match={step.match}
          tokens={[...tokens, ...own]}
          tail={`at most ${times(step.maxIterations)}`}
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

function blockSections(step: BlockStep): Array<{ label?: string; steps: AutomationStep[] }> {
  switch (step.kind) {
    case 'if':
      return [
        { label: 'Then', steps: step.then },
        ...(step.otherwise.length > 0 ? [{ label: 'Otherwise', steps: step.otherwise }] : []),
      ];
    case 'parallel':
      return step.branches.map((steps, i) => ({ label: `Branch ${i + 1}`, steps }));
    default:
      return [{ steps: step.steps }];
  }
}

function StepCard({ step, context }: { step: AutomationStep; context: OutlineContext }) {
  const { definition, catalog } = context;
  const meta = VERB_META[step.kind];
  const tokens = scopeAt(definition, catalog, step.id);
  return (
    <div
      data-testid={`automations-details-step-${step.id}`}
      className="flex items-start gap-[9px] rounded-md border-[0.5px] border-border bg-card px-[10px] py-[9px]"
    >
      <span className={cn('flex size-[24px] shrink-0 items-center justify-center rounded-md', meta.tintClass)}>
        <meta.icon size={13} className={meta.iconClass} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-foreground">{meta.label}</div>
        <div className="mt-0.5">
          {isBlock(step) ? (
            <BlockRule step={step} tokens={tokens} catalog={catalog} />
          ) : (
            <StepSummary step={step} tokens={tokens} catalog={catalog} />
          )}
        </div>
        {isBlock(step) &&
          blockSections(step).map(({ label, steps }) => (
            <div key={label ?? 'steps'} className="mt-2">
              {label && <div className="mb-1 text-xs font-medium text-muted-foreground">{label}</div>}
              <StepOutline steps={steps} context={context} />
            </div>
          ))}
      </div>
    </div>
  );
}

export function StepOutline({ steps, context }: { steps: AutomationStep[]; context: OutlineContext }) {
  if (steps.length === 0) return <p className="text-xs text-muted-foreground">No steps yet.</p>;
  return (
    <div className="flex flex-col gap-[8px]">
      {steps.map((step) => (
        <StepCard key={step.id} step={step} context={context} />
      ))}
    </div>
  );
}
