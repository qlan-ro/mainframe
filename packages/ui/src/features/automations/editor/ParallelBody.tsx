/**
 * ParallelBody — a list of independent branches, each its own `Recipe`.
 *
 * Unlike Repeat, a branch here is authored, not derived from an item list —
 * "Branch 1"/"Branch 2" are positional labels, not data. Removing a branch
 * that already holds steps offers Undo.
 */
import { X } from 'lucide-react';
import { onFirstClick } from '@/lib/first-click';
import type { ActionCatalogEntry, AutomationStep, ParallelBlock } from '../contract';
import type { TokenDescriptor } from '../domain/tokens';
import type { ValidationIssue } from '../domain/validate';
import { AddButton } from '../parts/AddButton';
import { Recipe } from './Recipe';
import { useBranchRemoved } from './remove-branch';

export interface ParallelBodyProps {
  step: ParallelBlock;
  onChange: (patch: Partial<ParallelBlock>) => void;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  issues: ValidationIssue[];
  depth: number;
}

interface BranchProps {
  stepId: string;
  index: number;
  branch: AutomationStep[];
  canRemove: boolean;
  onChange: (next: AutomationStep[]) => void;
  onRemove: () => void;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  issues: ValidationIssue[];
  depth: number;
}

function Branch({ stepId, index, branch, canRemove, onChange, onRemove, tokens, catalog, issues, depth }: BranchProps) {
  return (
    <div data-testid={`automations-parallel-branch-${stepId}-${index}`}>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="text-xs font-semibold text-muted-foreground">Branch {index + 1}</span>
        {canRemove && (
          <button
            type="button"
            data-testid={`automations-parallel-branch-remove-${stepId}-${index}`}
            onClick={onFirstClick(onRemove)}
            aria-label={`Remove branch ${index + 1}`}
            className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
          >
            <X size={10} aria-hidden />
          </button>
        )}
      </div>
      <Recipe
        steps={branch}
        onChange={onChange}
        tokens={tokens}
        catalog={catalog}
        issues={issues}
        depth={depth + 1}
        needsStep
        testId={`automations-parallel-recipe-${stepId}-${index}`}
      />
    </div>
  );
}

export function ParallelBody({ step, onChange, tokens, catalog, issues, depth }: ParallelBodyProps) {
  const branches = step.branches;
  const branchRemoved = useBranchRemoved();

  function setBranch(index: number, next: AutomationStep[]) {
    const arr = branches.slice();
    arr[index] = next;
    onChange({ branches: arr });
  }

  function removeBranch(index: number) {
    const steps = branches[index] ?? [];
    onChange({ branches: branches.filter((_, i) => i !== index) });
    if (steps.length === 0) return;
    branchRemoved(`Branch ${index + 1}`, step.id, (now) =>
      now.kind === 'parallel'
        ? { ...now, branches: [...now.branches.slice(0, index), steps, ...now.branches.slice(index)] }
        : now,
    );
  }

  return (
    <div className="flex flex-col gap-[14px]">
      {branches.map((branch, i) => (
        <Branch
          key={i}
          stepId={step.id}
          index={i}
          branch={branch}
          canRemove={branches.length > 2}
          onChange={(next) => setBranch(i, next)}
          onRemove={() => removeBranch(i)}
          tokens={tokens}
          catalog={catalog}
          issues={issues}
          depth={depth}
        />
      ))}
      <AddButton
        data-testid={`automations-parallel-add-branch-${step.id}`}
        onClick={() => onChange({ branches: [...branches, []] })}
      >
        Add branch
      </AddButton>
    </div>
  );
}
