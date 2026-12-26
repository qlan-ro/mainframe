import { useState } from 'react';
import { TriggerLabel, type Projects } from './TriggerLabel';
import { RowActions, Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { X } from 'lucide-react';
import { onFirstClick } from '@/lib/first-click';
import { cn } from '@/lib/utils';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AutomationEventName, AutomationTrigger, EventTrigger } from '../contract';
import { selectModalLibrary, useAutomationsStore } from '../data/use-automations-store';
import type { ValidationIssue } from '../domain/validate';
import { ISSUE_CARD, triggerKey, useIssueFocus } from './issue-focus';
import { hasError, IssueStrip } from './IssueStrip';
import { SchedulePicker } from './SchedulePicker';

import { WebhookTriggerCard } from './WebhookTriggerCard';

const EVENTS: Array<{ value: AutomationEventName; label: string }> = [
  { value: 'session.finished', label: 'A session finishes' },
  { value: 'automation.finished', label: 'Another automation finishes' },
  { value: 'automation.failed', label: 'Another automation fails' },
];

const SOURCE_FILTERABLE: ReadonlySet<AutomationEventName> = new Set<AutomationEventName>([
  'automation.finished',
  'automation.failed',
]);

const ANY_SOURCE = '__any__';

function EventTriggerFields({
  projects,
  projectId,
  trigger,
  onChange,
  testId,
}: {
  projects: Projects;
  projectId?: string | null;
  trigger: EventTrigger;
  onChange: (next: EventTrigger) => void;
  testId: string;
}) {
  const { definitions } = useAutomationsStore(selectModalLibrary);

  function handleEvent(event: AutomationEventName) {
    const next: EventTrigger = { id: trigger.id, kind: 'event', event };
    if (SOURCE_FILTERABLE.has(event) && trigger.automationId) next.automationId = trigger.automationId;
    if (event === 'session.finished' && projectId) next.projectId = projectId;
    onChange(next);
  }

  function handleSource(value: string) {
    const next: EventTrigger = { id: trigger.id, kind: 'event', event: trigger.event };
    if (value !== ANY_SOURCE) {
      if (session) next.projectId = value;
      else next.automationId = value;
    }
    onChange(next);
  }

  const session = trigger.event === 'session.finished';
  const sourceId = session ? trigger.projectId : trigger.automationId;
  const sources = (session ? projects : definitions).map((definition) => ({
    id: definition.id,
    label: definition.name,
  }));
  // A filter pointing at a deleted automation still filters — saying "Any" there would be a lie.
  if (sourceId && !sources.some((s) => s.id === sourceId)) {
    sources.push({ id: sourceId, label: session ? 'Unknown project' : `Unknown automation (${sourceId})` });
  }

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <EventName event={trigger.event} onChange={handleEvent} testId={testId} />
      <Source {...{ session, sourceId, handleSource, sources, testId }} />
    </div>
  );
}
function EventName({
  event,
  onChange,
  testId,
}: {
  event: AutomationEventName;
  onChange: (name: AutomationEventName) => void;
  testId: string;
}) {
  return (
    <Select value={event} onValueChange={(next) => onChange(next as AutomationEventName)}>
      <SelectTrigger size="sm" data-testid={`${testId}-event-name`} className="data-[size=sm]:h-7 w-[240px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {EVENTS.map((event) => (
          <SelectItem
            key={event.value}
            value={event.value}
            data-testid={`${testId}-event-name-option-${event.value.replace('.', '-')}`}
          >
            {event.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
function Source({
  session,
  sourceId,
  handleSource,
  sources,
  testId,
}: {
  session: boolean;
  sourceId?: string;
  handleSource: (id: string) => void;
  sources: { id: string; label: string }[];
  testId: string;
}) {
  return (
    <>
      <span className="text-xs text-muted-foreground">{session ? 'in' : 'from'}</span>
      <Select value={sourceId ?? ANY_SOURCE} onValueChange={handleSource}>
        <SelectTrigger size="sm" data-testid={`${testId}-event-source`} className="data-[size=sm]:h-7 w-[190px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY_SOURCE} data-testid={`${testId}-event-source-option-any`}>
            {session ? 'Any project' : 'Any automation'}
          </SelectItem>
          {sources.map((source) => (
            <SelectItem key={source.id} value={source.id} data-testid={`${testId}-event-source-option-${source.id}`}>
              {source.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {session && <span className="text-meta text-muted-foreground">Once per session</span>}
    </>
  );
}
export interface TriggerRowProps {
  projects: Projects;
  projectId?: string | null;
  initialOpen?: boolean;
  next?: string;
  trigger: AutomationTrigger;
  onChange: (next: AutomationTrigger | null) => void;
  /** The owning automation, absent until it is saved — only the webhook card needs it. */
  automationId?: string;
  issues: ValidationIssue[];
  testId: string;
}

function TriggerFields({
  projects,
  projectId,
  trigger,
  onChange,
  automationId,
  testId,
}: Omit<TriggerRowProps, 'issues'>) {
  switch (trigger.kind) {
    case 'schedule':
      return (
        <div className="mt-1.5">
          <SchedulePicker
            trigger={trigger}
            onChange={onChange}
            errorId={`${testId}-issues`}
            testId={`${testId}-schedule`}
          />
        </div>
      );
    case 'event':
      return (
        <EventTriggerFields
          projects={projects}
          projectId={projectId}
          trigger={trigger}
          onChange={onChange}
          testId={testId}
        />
      );
    case 'webhook':
      return <WebhookTriggerCard trigger={trigger} automationId={automationId} testId={testId} />;
  }
}

export function TriggerRow(props: TriggerRowProps) {
  const { trigger, onChange, issues, testId, projects, next } = props;
  const [open, setOpen] = useState(!!props.initialOpen);
  const ref = useIssueFocus(triggerKey(trigger.id), open, () => setOpen(true));
  const mine = issues.filter((i) => i.triggerId === trigger.id);
  return (
    <div
      ref={ref}
      {...ISSUE_CARD}
      data-testid={testId}
      className={cn('group min-w-0 flex-1 rounded-md focus-visible:focus-line-inset', hasError(mine) && 'text-fail')}
    >
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          aria-expanded={open}
          className="min-w-0 justify-start"
          data-testid={testId + '-toggle'}
          onClick={() => setOpen(!open)}
        >
          <FadeLabel>
            <TriggerLabel trigger={trigger} projects={projects} />
          </FadeLabel>
        </Button>
        <RowActions>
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
      {open && <TriggerFields {...props} />}
      {next && <div className="text-meta text-muted-foreground">Next run {next}</div>}
      <IssueStrip issues={mine} testId={testId + '-issues'} />
    </div>
  );
}
