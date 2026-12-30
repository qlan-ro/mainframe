/** Everything that can start an automation, and the trigger each choice begins as. */
import type { AutomationTrigger } from '../contract';
import { patternFor } from './schedule-patterns';

export const TRIGGER_GROUPS = [
  {
    label: 'On a schedule',
    choices: [
      { id: 'schedule', label: 'Every day' },
      { id: 'weekdays', label: 'Weekdays' },
      { id: 'weekly', label: 'On chosen days' },
      { id: '4', label: 'Every few hours' },
      { id: 'once', label: 'Once' },
    ],
  },
  {
    label: 'When something happens',
    choices: [
      { id: 'session.finished', label: 'A session finishes' },
      { id: 'automation.finished', label: 'Another automation finishes' },
      { id: 'automation.failed', label: 'Another automation fails' },
    ],
  },
  { label: 'From another app', choices: [{ id: 'webhook', label: 'Webhook', hint: 'a call to its web address' }] },
] as const;
type Choice = (typeof TRIGGER_GROUPS)[number]['choices'][number]['id'];

export function newTrigger(choice: Choice, projectId?: string | null): AutomationTrigger {
  const id = crypto.randomUUID();
  switch (choice) {
    case 'webhook':
      return { id, kind: 'webhook', hookId: crypto.randomUUID() };
    case 'session.finished':
      return { id, kind: 'event', event: choice, projectId: projectId ?? undefined };
    case 'automation.finished':
    case 'automation.failed':
      return { id, kind: 'event', event: choice };
    default:
      return {
        id,
        kind: 'schedule',
        schedule: patternFor(choice === 'schedule' ? 'daily' : choice),
        onMissed: 'run_once',
      };
  }
}
