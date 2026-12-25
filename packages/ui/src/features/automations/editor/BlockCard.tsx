/**
 * BlockCard — If/Repeat bracket frame: tinted border + left rule around the
 * block's own `IfBody`/`RepeatBody` (ts153 wf2-editor.jsx `WfStepCard`'s
 * block branch, extracted). Neither block kind carries a free-text name in
 * the contract, so the header shows the static `VERB_META` label — no
 * editable title, matching `StepCard`'s ask_me-only exception the other
 * direction (blocks get none at all).
 */
import { GripVertical, Trash2 } from 'lucide-react';
import { onFirstClick } from '@/lib/first-click';
import { cn } from '@/lib/utils';
import type {
  ActionCatalogEntry,
  AutomationStep,
  IfBlock,
  LoopBlock,
  ParallelBlock,
  RepeatBlock,
  RetryBlock,
} from '../contract';
import type { TokenDescriptor } from '../domain/tokens';
import type { ValidationIssue } from '../domain/validate';
import { confirmBlockRemoval } from './confirm-step-loss';
import { IfBody } from './IfBody';
import { ISSUE_CARD, stepKey, useIssueFocus } from './issue-focus';
import { hasError, IssueStrip } from './IssueStrip';
import { LoopBody } from './LoopBody';
import { ParallelBody } from './ParallelBody';
import { RepeatBody } from './RepeatBody';
import { RetryBody } from './RetryBody';
import { VERB_META } from './verb-meta';

export interface BlockCardProps {
  step: IfBlock | RepeatBlock | LoopBlock | RetryBlock | ParallelBlock;
  onChange: (next: AutomationStep | null) => void;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  issues: ValidationIssue[];
  depth: number;
  onDragStart: () => void;
  onDragEnd: () => void;
}

export function BlockCard({ step, onChange, tokens, catalog, issues, depth, onDragStart, onDragEnd }: BlockCardProps) {
  const meta = VERB_META[step.kind];
  const Icon = meta.icon;
  const myIssues = issues.filter((i) => i.stepId === step.id);
  const bad = hasError(myIssues);
  const ref = useIssueFocus(stepKey(step.id));

  function patch(
    p: Partial<IfBlock> | Partial<RepeatBlock> | Partial<LoopBlock> | Partial<RetryBlock> | Partial<ParallelBlock>,
  ) {
    onChange({ ...step, ...p } as AutomationStep);
  }

  async function remove() {
    if (await confirmBlockRemoval(step, meta.label)) onChange(null);
  }

  return (
    <div
      ref={ref}
      {...ISSUE_CARD}
      data-testid={`automations-step-${step.id}`}
      className={cn(
        'overflow-hidden rounded-lg border-[0.5px] focus-visible:focus-line-inset',
        bad ? 'border-fail/55' : meta.borderClass,
        meta.cardTintClass ?? meta.tintClass,
      )}
    >
      <div className="flex items-center gap-[9px] px-2.5 py-[9px]">
        <button
          type="button"
          draggable
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          data-testid={`automations-step-grip-${step.id}`}
          aria-label="Drag to reorder"
          className="flex shrink-0 cursor-grab items-center text-muted-foreground"
        >
          <GripVertical size={14} aria-hidden />
        </button>
        <span className={cn('flex size-[27px] shrink-0 items-center justify-center rounded-md', meta.tintClass)}>
          <Icon size={14} className={meta.iconClass} aria-hidden />
        </span>
        <span className="flex-1 text-sm font-semibold tracking-tight text-foreground">{meta.label}</span>
        <button
          type="button"
          data-testid={`automations-step-delete-${step.id}`}
          onClick={onFirstClick(() => void remove())}
          aria-label="Remove step"
          className="flex size-[28px] shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted"
        >
          <Trash2 size={12} aria-hidden />
        </button>
      </div>
      <IssueStrip issues={myIssues} testId={`automations-step-issues-${step.id}`} />
      <div className={cn('pr-[10px] pb-[11px] pl-[12px]', myIssues.length > 0 && 'pt-[10px]')}>
        <div className={cn('flex flex-col gap-[11px] border-l-2 pl-[12px]', meta.borderClass)}>
          {step.kind === 'if' && (
            <IfBody step={step} onChange={patch} tokens={tokens} catalog={catalog} issues={issues} depth={depth} />
          )}
          {step.kind === 'repeat' && (
            <RepeatBody step={step} onChange={patch} tokens={tokens} catalog={catalog} issues={issues} depth={depth} />
          )}
          {step.kind === 'loop' && (
            <LoopBody step={step} onChange={patch} tokens={tokens} catalog={catalog} issues={issues} depth={depth} />
          )}
          {step.kind === 'retry' && (
            <RetryBody step={step} onChange={patch} tokens={tokens} catalog={catalog} issues={issues} depth={depth} />
          )}
          {step.kind === 'parallel' && (
            <ParallelBody
              step={step}
              onChange={patch}
              tokens={tokens}
              catalog={catalog}
              issues={issues}
              depth={depth}
            />
          )}
        </div>
      </div>
    </div>
  );
}
