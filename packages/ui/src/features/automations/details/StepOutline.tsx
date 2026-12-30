/** StepOutline — an automation's steps, read-only: each one's summary, and for a block what decides it and the steps inside. */
import { cn } from '@/lib/utils';
import type { ActionCatalogEntry, AutomationDefinition, AutomationStep } from '../contract';
import { scopeAt } from '../domain/tokens';
import { BlockSummary, type BlockStep } from '../editor/BlockSummary';
import { StepSummary } from '../editor/StepSummary';
import { VERB_META } from '../editor/verb-meta';

interface OutlineContext {
  definition: AutomationDefinition;
  catalog: ActionCatalogEntry[];
}

const isBlock = (step: AutomationStep): step is BlockStep => VERB_META[step.kind].block === true;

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
            <BlockSummary step={step} tokens={tokens} catalog={catalog} />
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
