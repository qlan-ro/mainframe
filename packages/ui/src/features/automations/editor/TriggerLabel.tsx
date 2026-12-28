import { ALL_SCOPE } from '../data/library-cache';
import { selectLibrary, useAutomationsStore } from '../data/use-automations-store';
import { CLOCK } from '../domain/moments';
import { summarizeTrigger } from '../domain/trigger-summary';
import type { AutomationTrigger } from '../contract';

export type Projects = ReadonlyArray<{ id: string; name: string }>;
export function TriggerLabel({ trigger: t, projects }: { trigger: AutomationTrigger; projects: Projects }) {
  const { definitions } = useAutomationsStore(selectLibrary(ALL_SCOPE));
  if (t.kind !== 'event')
    return t.kind === 'schedule' && t.schedule.type === 'once' && !t.schedule.at ? 'Once' : summarizeTrigger(t, CLOCK);
  if (t.event === 'session.finished') {
    const name = t.projectId ? (projects.find((p) => p.id === t.projectId)?.name ?? 'Unknown project') : 'any project';
    return `A session finishes in ${name}`;
  }
  const source = t.automationId && (definitions.find((d) => d.id === t.automationId)?.name ?? 'Unknown automation');
  return (
    <>
      Another automation {t.event === 'automation.failed' ? 'fails' : 'finishes'}
      {source && <span className="ml-1.5 text-muted-foreground"> {source}</span>}
    </>
  );
}
