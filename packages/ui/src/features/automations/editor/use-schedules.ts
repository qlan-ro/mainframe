/** What the daemon says about each schedule in the open draft: when it runs next, or why it never will. */
import { useEffect, useState } from 'react';
import { useNow } from '@/lib/use-now';
import type { AutomationDefinition, AutomationTrigger, ScheduleTrigger } from '../contract';
import { useAutomationsStore } from '../data/use-automations-store';
import { describeNextRuns } from '../domain/moments';
import type { ValidationIssue } from '../domain/validate';

type Answer = number[] | 'error';

const isSchedule = (trigger: AutomationTrigger): trigger is ScheduleTrigger => trigger.kind === 'schedule';

/** The next runs per schedule, asked again as time passes. */
function useNextRuns(schedules: ScheduleTrigger[]): Record<string, Answer> {
  const gateway = useAutomationsStore((s) => s.gateway);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const key = JSON.stringify(schedules.map((t) => t.schedule));
  useEffect(() => {
    const patterns = JSON.parse(key) as ScheduleTrigger['schedule'][];
    if (!patterns.length) return;
    let active = true;
    const ask = (schedule: ScheduleTrigger['schedule']) =>
      gateway.previewSchedule(schedule).then(
        ({ nextRuns }): Answer => nextRuns,
        (): Answer => 'error',
      );
    async function refresh() {
      const pairs = await Promise.all(patterns.map(async (p) => [JSON.stringify(p), await ask(p)] as const));
      if (active) setAnswers(Object.fromEntries(pairs));
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [gateway, key]);
  return answers;
}

/** The daemon keeps a one-off that has run, as long as nobody changes its date. */
function isSavedOneOff({ id, schedule }: ScheduleTrigger, saved?: AutomationDefinition): boolean {
  const before = saved?.triggers.find((t) => t.id === id);
  return (
    schedule.type === 'once' &&
    before?.kind === 'schedule' &&
    before.schedule.type === 'once' &&
    before.schedule.at === schedule.at
  );
}

export function useSchedules(triggers: AutomationTrigger[], saved?: AutomationDefinition) {
  const schedules = triggers.filter(isSchedule).filter(({ schedule }) => !('at' in schedule) || schedule.at);
  const answers = useNextRuns(schedules);
  const now = useNow(schedules.length > 0);
  const issues: ValidationIssue[] = [];
  const notes: Record<string, string> = {};
  for (const trigger of schedules) {
    const { id, schedule } = trigger;
    const answer = answers[JSON.stringify(schedule)];
    if (!answer) continue;
    if (answer === 'error') notes[id] = 'Couldn’t check the next run.';
    else if (answer.length > 0) {
      notes[id] = describeNextRuns(schedule.type === 'every_n_hours' ? answer : answer.slice(0, 1), now);
    } else if (isSavedOneOff(trigger, saved)) notes[id] = 'This time has passed.';
    else {
      const msg = 'This time has passed. Pick a future date and time.';
      issues.push({ stepId: null, triggerId: id, level: 'error', msg });
    }
  }
  return { notes, issues };
}
