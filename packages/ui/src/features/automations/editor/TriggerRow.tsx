/** One trigger: what starts the automation in words, and under it the fields that change it. */
import { useState, type ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { Button, RowActions } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { onFirstClick } from '@/lib/first-click';
import { cn } from '@/lib/utils';
import type { AutomationTrigger } from '../contract';
import type { ValidationIssue } from '../domain/validate';
import { EventTriggerFields } from './EventTriggerFields';
import { ISSUE_CARD, triggerKey, useIssueFocus } from './issue-focus';
import { hasError, IssueStrip } from './IssueStrip';
import { SchedulePicker } from './SchedulePicker';
import { TRIGGER_META } from './trigger-meta';
import { TriggerLabel, type Projects } from './TriggerLabel';
import { WebhookTriggerCard } from './WebhookTriggerCard';

export interface TriggerRowProps {
  projects: Projects;
  projectId?: string | null;
  initialOpen?: boolean;
  /** When it runs next. */
  note?: string;
  /** Set when this is the only trigger: the words around it make one sentence. */
  sentence?: { before: ReactNode; after: ReactNode };
  trigger: AutomationTrigger;
  onChange: (next: AutomationTrigger | null) => void;
  /** The owning automation, absent until it is saved — only the webhook card needs it. */
  automationId?: string;
  issues: ValidationIssue[];
  testId: string;
}

type FieldsProps = Pick<
  TriggerRowProps,
  'projects' | 'projectId' | 'trigger' | 'onChange' | 'automationId' | 'testId'
> & {
  invalid: boolean;
};

function TriggerFields({ trigger, onChange, automationId, testId, invalid, ...project }: FieldsProps) {
  switch (trigger.kind) {
    case 'schedule':
      return (
        <SchedulePicker
          trigger={trigger}
          onChange={onChange}
          errorId={invalid ? `${testId}-issues` : undefined}
          testId={`${testId}-schedule`}
        />
      );
    case 'event':
      return <EventTriggerFields {...project} trigger={trigger} onChange={onChange} testId={testId} />;
    case 'webhook':
      return <WebhookTriggerCard trigger={trigger} automationId={automationId} testId={testId} />;
  }
}

interface ToggleProps extends Pick<TriggerRowProps, 'trigger' | 'projects' | 'testId'> {
  open: boolean;
  onToggle: () => void;
  invalid: boolean;
  fill: boolean;
}

function Toggle({ trigger, projects, testId, open, onToggle, invalid, fill }: ToggleProps) {
  const { icon: Icon } = TRIGGER_META[trigger.kind];
  return (
    <Button
      variant="outline"
      aria-expanded={open}
      className={cn(
        'max-w-full min-w-0 justify-start font-normal',
        fill && 'flex-1',
        invalid && 'border-fail/55 dark:border-fail/55',
      )}
      data-testid={testId + '-toggle'}
      onClick={onToggle}
    >
      <Icon data-icon="inline-start" className="text-muted-foreground" aria-hidden />
      <FadeLabel className={cn(fill && 'flex-1 text-left')}>
        <TriggerLabel trigger={trigger} projects={projects} />
      </FadeLabel>
      <ChevronDown
        data-icon="inline-end"
        className={cn('text-muted-foreground transition-transform', open && 'rotate-180')}
        aria-hidden
      />
    </Button>
  );
}

export function TriggerRow({ note, sentence, issues, initialOpen, ...props }: TriggerRowProps) {
  const { trigger, onChange, testId, projects } = props;
  const [open, setOpen] = useState(!!initialOpen);
  const ref = useIssueFocus(triggerKey(trigger.id), open, () => setOpen(true));
  const mine = issues.filter((i) => i.triggerId === trigger.id);
  const invalid = hasError(mine);
  return (
    <div
      ref={ref}
      {...ISSUE_CARD}
      data-testid={testId}
      className="group flex min-w-0 flex-col gap-2 rounded-md focus-visible:focus-line-inset"
    >
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {sentence?.before}
          <Toggle
            {...{ trigger, projects, testId, open, invalid }}
            onToggle={() => setOpen(!open)}
            fill={sentence === undefined}
          />
          {sentence?.after}
        </div>
        <RowActions className="h-8">
          <Button
            variant="ghost"
            size="icon-xs"
            data-testid={testId + '-remove'}
            aria-label="Remove trigger"
            onClick={onFirstClick(() => onChange(null))}
          >
            <X />
          </Button>
        </RowActions>
      </div>
      {open && (
        <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-3">
          <TriggerFields {...props} invalid={invalid} />
        </div>
      )}
      {note && <p className="text-meta text-muted-foreground">{note}</p>}
      <IssueStrip issues={mine} testId={testId + '-issues'} />
    </div>
  );
}
