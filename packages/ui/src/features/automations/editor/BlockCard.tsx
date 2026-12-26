import { useContext, useState } from 'react';
import { BlockSummary } from './BlockSummary';
import { StepHeading, type Controls } from './StepHeading';
import { innerSteps } from './confirm-step-loss';
import { IssueFocusContext } from './issue-focus';
import { FailureNote } from './FailureNote';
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

export interface BlockCardProps extends Controls {
  step: IfBlock | RepeatBlock | LoopBlock | RetryBlock | ParallelBlock;
  onChange: (next: AutomationStep | null) => void;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  issues: ValidationIssue[];
  depth: number;
}

const issuesInside = (step: AutomationStep, issues: ValidationIssue[]): ValidationIssue[] =>
  innerSteps(step).flatMap((inner) => [
    ...issues.filter((issue) => issue.stepId === inner.id),
    ...issuesInside(inner, issues),
  ]);

/** What a closed block hides: how many of its steps' problems wait inside. */
function InnerIssues({ issues, stepId }: { issues: ValidationIssue[]; stepId: string }) {
  const errors = issues.filter((issue) => issue.level === 'error').length;
  if (issues.length === 0) return null;
  return (
    <p
      data-testid={`automations-step-inside-${stepId}`}
      className={cn('px-2 pb-2 text-xs font-semibold', errors > 0 ? 'text-fail' : 'text-warning')}
    >
      {errors > 0 ? `${errors} to fix inside` : `${issues.length} to check inside`}
    </p>
  );
}

function useBlock(step: BlockCardProps['step'], controls: Controls, issues: ValidationIssue[]) {
  const meta = VERB_META[step.kind];
  const [open, setOpen] = useState(controls.initialOpen);
  const request = useContext(IssueFocusContext);
  const [original] = useState(() => JSON.stringify(step));
  const failure = request?.key === stepKey(step.id) && original === JSON.stringify(step) ? request.failure : undefined;
  const [lastRequest, remember] = useState<typeof request>(null);
  function contains(item: AutomationStep): boolean {
    return stepKey(item.id) === request?.key || innerSteps(item).some(contains);
  }
  if (request && request !== lastRequest) {
    remember(request);
    if (contains(step)) setOpen(true);
  }

  const myIssues = issues.filter((i) => i.stepId === step.id);
  const bad = hasError(myIssues);
  const ref = useIssueFocus(stepKey(step.id), open, () => setOpen(true), controls.initialOpen);

  return { meta, open, setOpen, failure, myIssues, bad, ref };
}
function Body({ step, onChange, tokens, catalog, issues, depth }: BlockCardProps) {
  function patch(
    p: Partial<IfBlock> | Partial<RepeatBlock> | Partial<LoopBlock> | Partial<RetryBlock> | Partial<ParallelBlock>,
  ) {
    onChange({ ...step, ...p } as AutomationStep);
  }

  const props = { onChange: patch, tokens, catalog, issues, depth };
  switch (step.kind) {
    case 'if':
      return <IfBody {...props} step={step} />;
    case 'repeat':
      return <RepeatBody {...props} step={step} />;
    case 'loop':
      return <LoopBody {...props} step={step} />;
    case 'retry':
      return <RetryBody {...props} step={step} />;
    case 'parallel':
      return <ParallelBody {...props} step={step} />;
  }
}
export function BlockCard(props: BlockCardProps) {
  const { step, onChange, tokens, catalog } = props;
  const { meta, open, setOpen, failure, myIssues, bad, ref } = useBlock(step, props, props.issues);
  const inside = issuesInside(step, props.issues);
  const count = innerSteps(step).length;
  const unfinished = myIssues.length > 0;
  const undecided = unfinished && step.kind === 'if' && step.conditions.length === 0;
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
        bad || (!open && hasError(inside)) ? 'border-fail/55' : meta.borderClass,
        meta.cardTintClass ?? meta.tintClass,
      )}
    >
      <StepHeading
        {...props}
        id={step.id}
        kind={step.kind}
        open={open}
        label={meta.label}
        toggle={() => setOpen(!open)}
        remove={() => void remove()}
      >
        {!undecided && (
          <>
            <BlockSummary step={step} tokens={tokens} catalog={catalog} oneLine hideEmpty={unfinished} /> ·{' '}
          </>
        )}
        {count} {count === 1 ? 'step' : 'steps'}
      </StepHeading>
      {failure && (
        <div className="px-2 pb-1">
          <FailureNote failure={failure} />
        </div>
      )}
      <IssueStrip issues={myIssues} className="pr-2 pb-2 pl-10" testId={`automations-step-issues-${step.id}`} />
      {!open && <InnerIssues issues={inside} stepId={step.id} />}
      {open && (
        <div className={cn('pr-[10px] pb-[11px] pl-[12px]', unfinished && 'pt-[10px]')}>
          <div className={cn('flex flex-col gap-[11px] border-l-2 pl-[12px]', meta.borderClass)}>
            <Body {...props} />
          </div>
        </div>
      )}
    </div>
  );
}
