/** What has to happen for an event trigger to start the automation, and where. */
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AutomationEventName, EventTrigger } from '../contract';
import { ALL_SCOPE } from '../data/library-cache';
import { selectLibrary, useAutomationsStore } from '../data/use-automations-store';
import type { Projects } from './TriggerLabel';

const EVENTS: Array<{ value: AutomationEventName; label: string }> = [
  { value: 'session.finished', label: 'A session finishes' },
  { value: 'automation.finished', label: 'Another automation finishes' },
  { value: 'automation.failed', label: 'Another automation fails' },
];

const ANY_SOURCE = '__any__';

export interface EventTriggerFieldsProps {
  projects: Projects;
  projectId?: string | null;
  trigger: EventTrigger;
  onChange: (next: EventTrigger) => void;
  testId: string;
}

export function EventTriggerFields({ projects, projectId, trigger, onChange, testId }: EventTriggerFieldsProps) {
  const { definitions } = useAutomationsStore(selectLibrary(ALL_SCOPE));
  const session = trigger.event === 'session.finished';

  function handleEvent(event: AutomationEventName) {
    const next: EventTrigger = { id: trigger.id, kind: 'event', event };
    if (event === 'session.finished') {
      if (projectId) next.projectId = projectId;
    } else if (trigger.automationId) next.automationId = trigger.automationId;
    onChange(next);
  }

  function handleSource(value: string) {
    const next: EventTrigger = { id: trigger.id, kind: 'event', event: trigger.event };
    if (value !== ANY_SOURCE) next[session ? 'projectId' : 'automationId'] = value;
    onChange(next);
  }

  const sourceId = session ? trigger.projectId : trigger.automationId;
  const sources = (session ? projects : definitions).map(({ id, name }) => ({ id, name }));
  // A filter pointing at a deleted automation still filters — saying "Any" there would be a lie.
  if (sourceId && !sources.some((s) => s.id === sourceId)) {
    sources.push({ id: sourceId, name: session ? 'Unknown project' : `Unknown automation (${sourceId})` });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <EventName event={trigger.event} onChange={handleEvent} testId={`${testId}-event-name`} />
        <span className="text-control text-muted-foreground">{session ? 'in' : 'from'}</span>
        <Source {...{ session, sourceId, sources }} onChange={handleSource} testId={`${testId}-event-source`} />
      </div>
      {session && <p className="text-meta text-muted-foreground">Once per session</p>}
    </>
  );
}

interface EventNameProps {
  event: AutomationEventName;
  onChange: (name: AutomationEventName) => void;
  testId: string;
}

function EventName({ event, onChange, testId }: EventNameProps) {
  return (
    <Select value={event} onValueChange={(next) => onChange(next as AutomationEventName)}>
      <SelectTrigger size="sm" aria-label="Event" data-testid={testId} className="max-w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="w-auto max-w-72 min-w-(--radix-select-trigger-width)">
        {EVENTS.map(({ value, label }) => (
          <SelectItem key={value} value={value} data-testid={`${testId}-option-${value.replace('.', '-')}`}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface SourceProps {
  session: boolean;
  sourceId?: string;
  sources: { id: string; name: string }[];
  onChange: (id: string) => void;
  testId: string;
}

function Source({ session, sourceId, sources, onChange, testId }: SourceProps) {
  return (
    <Select value={sourceId ?? ANY_SOURCE} onValueChange={onChange}>
      <SelectTrigger
        size="sm"
        aria-label={session ? 'Project' : 'Automation'}
        data-testid={testId}
        className="max-w-[min(15rem,100%)]"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="w-auto max-w-72 min-w-(--radix-select-trigger-width)">
        <SelectItem value={ANY_SOURCE} data-testid={`${testId}-option-any`}>
          {session ? 'Any project' : 'Any automation'}
        </SelectItem>
        {sources.map(({ id, name }) => (
          <SelectItem key={id} value={id} data-testid={`${testId}-option-${id}`}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
