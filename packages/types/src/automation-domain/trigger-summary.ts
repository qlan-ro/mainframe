/**
 * Human-readable one-line summary for a trigger row (`editor/TriggerRow.tsx`,
 * `library/LibraryRow.tsx`'s trigger chips, in `packages/ui`).
 */
import type { AutomationEventName, AutomationTrigger, SchedulePattern } from '../automation.js';

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** How the reader's app writes a saved `HH:MM` and `YYYY-MM-DD`. */
export interface TriggerClock {
  time: (at: string) => string;
  date: (day: string) => string;
}

const AS_SAVED: TriggerClock = { time: (at) => at, date: (day) => day };

function summarizeSchedule(schedule: SchedulePattern, { time, date }: TriggerClock): string {
  switch (schedule.type) {
    case 'daily':
      return `Every day at ${time(schedule.at)}`;
    case 'weekdays':
      return `Weekdays at ${time(schedule.at)}`;
    case 'weekly': {
      const days = schedule.days.map((d) => WEEKDAY_NAMES[d] ?? String(d)).join(', ');
      return `Every ${days} at ${time(schedule.at)}`;
    }
    case 'every_n_hours':
      return `Every ${schedule.n} hour${schedule.n === 1 ? '' : 's'}`;
    case 'once': {
      const [day = '', at = ''] = schedule.at.split('T');
      return `Once on ${date(day)} at ${time(at)}`;
    }
  }
}

const EVENT_SUMMARY: Record<AutomationEventName, string> = {
  'session.finished': 'When a chat session finishes',
  'automation.finished': 'When another automation finishes',
  'automation.failed': 'When another automation fails',
};

export function summarizeTrigger(trigger: AutomationTrigger, clock = AS_SAVED): string {
  switch (trigger.kind) {
    case 'schedule':
      return summarizeSchedule(trigger.schedule, clock);
    case 'event':
      return EVENT_SUMMARY[trigger.event];
    case 'webhook':
      return 'Webhook';
  }
}
