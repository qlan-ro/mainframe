/**
 * LoopBody — a condition loop's continue test, its pass ceiling,
 * and the steps it repeats.
 *
 * The condition rows are `IfBody`'s, deliberately: a loop's test and an `if`'s
 * are the same question asked at different times, and giving them two editors
 * would make them look like two languages.
 *
 * The pass ceiling is a required field, not an advanced option, because the
 * engine fails a loop that exhausts it — so a user who never sees the number
 * cannot understand the failure when it arrives.
 */
import { X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { onFirstClick } from '@/lib/first-click';
import type { ActionCatalogEntry, ConditionRow as ConditionRowModel, LoopBlock } from '../contract';
import { comparatorsFor } from '../domain/comparators';
import { loopConditionScope, type TokenDescriptor } from '../domain/tokens';
import type { ValidationIssue } from '../domain/validate';
import { AddButton } from '../parts/AddButton';
import { ConditionRow } from './ConditionRow';
import { gap } from './issue-focus';
import { Recipe } from './Recipe';

export interface LoopBodyProps {
  step: LoopBlock;
  onChange: (patch: Partial<LoopBlock>) => void;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  issues: ValidationIssue[];
  depth: number;
}

export function LoopBody({ step, onChange, tokens, catalog, issues, depth }: LoopBodyProps) {
  const conditions = step.conditions;
  const conditionTokens = loopConditionScope(step, tokens, catalog);

  function setCondition(index: number, next: ConditionRowModel) {
    const arr = conditions.slice();
    arr[index] = next;
    onChange({ conditions: arr });
  }

  function addCondition() {
    const first = conditionTokens[0];
    if (!first) return;
    const comparator = comparatorsFor(first.type)[0] ?? 'is';
    onChange({ conditions: [...conditions, { token: first.ref, comparator }] });
  }

  return (
    <div className="flex flex-col gap-[11px]">
      <div className="flex flex-col gap-[7px]">
        {conditions.map((condition, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            {i > 0 && (
              <span className="w-7 text-xs font-semibold text-muted-foreground">
                {step.match === 'any' ? 'or' : 'and'}
              </span>
            )}
            <ConditionRow
              condition={condition}
              tokens={conditionTokens}
              onChange={(next) => setCondition(i, next)}
              testId={`automations-condition-${step.id}-${i}`}
            />
            {conditions.length > 1 && (
              <button
                type="button"
                data-testid={`automations-condition-remove-${step.id}-${i}`}
                onClick={onFirstClick(() => onChange({ conditions: conditions.filter((_, index) => index !== i) }))}
                aria-label="Remove condition"
                className="flex size-[22px] items-center justify-center rounded-sm text-muted-foreground hover:bg-muted"
              >
                <X size={11} aria-hidden />
              </button>
            )}
          </div>
        ))}
        <AddButton
          data-testid={`automations-condition-add-${step.id}`}
          onClick={addCondition}
          {...gap(conditions.length === 0)}
        >
          Add condition
        </AddButton>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Give up after</span>
        <Input
          data-testid={`automations-loop-max-${step.id}`}
          aria-label="Passes"
          aria-required
          type="number"
          min={1}
          max={500}
          inputMode="numeric"
          value={step.maxIterations === 0 ? '' : String(step.maxIterations)}
          onChange={(e) => {
            const parsed = Number.parseInt(e.target.value, 10);
            onChange({ maxIterations: Number.isNaN(parsed) || parsed < 0 ? 0 : parsed });
          }}
          className="h-7 w-[72px] px-2"
        />
        <span className="text-xs text-muted-foreground">passes, and fail</span>
      </div>

      <Recipe
        steps={step.steps}
        onChange={(steps) => onChange({ steps })}
        tokens={tokens}
        catalog={catalog}
        issues={issues}
        depth={depth + 1}
        inLoop
        needsStep
        testId={`automations-loop-recipe-${step.id}`}
      />
    </div>
  );
}
