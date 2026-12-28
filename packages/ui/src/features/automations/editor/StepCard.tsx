import { StepHeading, type Controls } from './StepHeading';
import { useContext } from 'react';
import { IssueFocusContext } from './issue-focus';
import { createElement, useState, type FC } from 'react';
import { FailureNote } from './FailureNote';
import { cn } from '@/lib/utils';
import type { ActionCatalogEntry, AutomationStep } from '../contract';
import type { TokenDescriptor } from '../domain/tokens';
import type { ValidationIssue } from '../domain/validate';
import { AgentConfig } from '../steps/AgentConfig';
import { AskMeConfig } from '../steps/AskMeConfig';
import { ActionConfig } from '../steps/ActionConfig';
import { NotifyConfig } from '../steps/NotifyConfig';
import { SetValueConfig } from '../steps/SetValueConfig';
import { BreakConfig } from '../steps/BreakConfig';
import { WaitConfig } from '../steps/WaitConfig';
import { ISSUE_CARD, stepKey, useIssueFocus, type StepFailure } from './issue-focus';
import { hasError, IssueStrip } from './IssueStrip';
import { StepSummary, type LeafStep } from './StepSummary';
import { VERB_META } from './verb-meta';

interface StepConfigProps<K extends LeafStep['kind']> {
  step: Extract<LeafStep, { kind: K }>;
  onChange: (next: Extract<LeafStep, { kind: K }>) => void;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  testId: string;
}

const STEP_CONFIGS: { [K in LeafStep['kind']]: FC<StepConfigProps<K>> } = {
  ask_agent: AgentConfig,
  ask_me: AskMeConfig,
  run_action: ActionConfig,
  set_variable: SetValueConfig,
  notify: NotifyConfig,
  wait: WaitConfig,
  break: BreakConfig,
};

/**
 * Generic so `step`, `onChange` and the pane stay tied to one `kind` — no cast
 * bridges them. `createElement`, not JSX: JSX resolves the element type through
 * `LibraryManagedAttributes`, which collapses the deferred `STEP_CONFIGS[K]`
 * into a union of all five panes and then rejects every prop set.
 */
function StepConfig<K extends LeafStep['kind']>({ kind, props }: { kind: K; props: StepConfigProps<K> }) {
  return createElement<StepConfigProps<K>>(STEP_CONFIGS[kind], props);
}

export interface StepCardProps extends Controls {
  step: LeafStep;
  onChange: (next: AutomationStep | null) => void;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  issues: ValidationIssue[];
}

export function StepCard({ step, onChange, tokens, catalog, issues, ...controls }: StepCardProps) {
  const [open, setOpen] = useState(controls.initialOpen);
  const meta = VERB_META[step.kind];
  const request = useContext(IssueFocusContext);
  const [original] = useState(() => JSON.stringify(step));
  const failure = request?.key === stepKey(step.id) && original === JSON.stringify(step) ? request.failure : undefined;

  const myIssues = issues.filter((i) => i.stepId === step.id);
  // Only an error keeps the user from saving, so only an error gets the
  // blocking red; a warning says "check this", not "you are stuck".
  const bad = hasError(myIssues);
  const ref = useIssueFocus(stepKey(step.id), open, () => setOpen(true), controls.initialOpen);

  return (
    <div
      ref={ref}
      {...ISSUE_CARD}
      data-testid={`automations-step-${step.id}`}
      className={cn(
        'overflow-hidden rounded-md border-[0.5px] bg-card focus-visible:focus-line-inset',
        !open && 'hover:bg-accent',
        bad ? 'border-fail/55' : 'border-border',
      )}
    >
      <StepHeading
        {...controls}
        id={step.id}
        kind={step.kind}
        open={open}
        label={step.kind === 'ask_me' ? step.title || meta.label : meta.label}
        toggle={() => setOpen(!open)}
        remove={() => onChange(null)}
      >
        <StepSummary hideEmpty={myIssues.length > 0} step={step} tokens={tokens} catalog={catalog} />
      </StepHeading>
      <IssueStrip issues={myIssues} className="pr-2 pb-2 pl-10" testId={`automations-step-issues-${step.id}`} />
      {open && (
        <StepFields
          {...controls}
          step={step}
          tokens={tokens}
          catalog={catalog}
          issues={issues}
          onChange={onChange}
          failure={failure}
        />
      )}
    </div>
  );
}

function StepFields({ step, onChange, tokens, catalog, failure }: StepCardProps & { failure?: StepFailure }) {
  return (
    <div
      data-testid={`automations-step-config-${step.id}`}
      className="border-t-[0.5px] border-border pt-3 pr-3 pb-3 pl-3"
    >
      {failure && (
        <div className="mb-2">
          <FailureNote failure={failure} />
        </div>
      )}
      <StepConfig
        kind={step.kind}
        props={{ step, onChange, tokens, catalog, testId: `automations-step-config-${step.id}` }}
      />
    </div>
  );
}
