import { useAutomationsStore, selectModalLibrary } from '../data/use-automations-store';
import { summarizeTrigger } from '../domain/trigger-summary';
import type { AutomationTrigger } from '../contract';
export type Projects = ReadonlyArray<{ id: string; name: string }>;
export function TriggerLabel({ trigger: t, projects }: { trigger: AutomationTrigger; projects: Projects }) {
  const { definitions } = useAutomationsStore(selectModalLibrary);
  if (t.kind !== 'event')
    return t.kind === 'schedule' && t.schedule.type === 'once' && !t.schedule.at ? 'Once' : summarizeTrigger(t);
  if (t.event === 'session.finished') {
    const name = t.projectId ? (projects.find((p) => p.id === t.projectId)?.name ?? 'Unknown project') : 'any project';
    return `A session finishes in ${name}`;
  }
  const name = t.automationId
    ? (definitions.find((d) => d.id === t.automationId)?.name ?? 'Unknown automation')
    : 'Another automation';
  return `${name} ${t.event === 'automation.failed' ? 'fails' : 'finishes'}`;
}
