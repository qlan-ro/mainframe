import { useEffect, useState } from 'react';
import { useAutomationsStore } from '../data/use-automations-store';
import type { AutomationTrigger } from '../contract';
import type { ValidationIssue } from '../domain/validate';

export function useSchedules(triggers: AutomationTrigger[]) {
  const gateway = useAutomationsStore((s) => s.gateway);
  const [results, set] = useState<Record<string, number | null | 'error'>>({});
  const schedules = triggers.filter((t) => t.kind === 'schedule');
  const key = JSON.stringify(schedules);
  useEffect(() => {
    if (!schedules.length) return;
    let active = true;
    async function refresh() {
      const pairs = await Promise.all(
        schedules.map(async (t) => {
          const value = await gateway.previewSchedule(t.schedule).then(
            (r) => r.nextRunAt,
            () => 'error' as const,
          );
          return [JSON.stringify(t), value] as const;
        }),
      );
      if (active) set(Object.fromEntries(pairs));
    }
    void refresh();
    const timer = setInterval(refresh, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [gateway, key]);
  const issues: ValidationIssue[] = [];
  const times: Record<string, string> = {};
  for (const t of schedules) {
    const result = results[JSON.stringify(t)];
    if (typeof result === 'number') {
      times[t.id] = new Date(result).toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } else if (t.schedule.type === 'once' && t.schedule.at) {
      const msg =
        result === null
          ? 'This time has passed. Pick a future date and time.'
          : result === 'error'
            ? 'Couldn’t check the date.'
            : 'Checking the date…';
      issues.push({ stepId: null, triggerId: t.id, level: 'error', msg });
    } else if (result === 'error') times[t.id] = 'unavailable';
  }
  return { times, issues };
}
