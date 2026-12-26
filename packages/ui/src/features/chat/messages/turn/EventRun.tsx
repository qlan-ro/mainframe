import { List } from 'lucide-react';
import type { Step } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import { resolveToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import { MarkerPill } from '../../tools/markers/MarkerPill';
import { EventMarker } from '../../tools/markers/EventMarker';

const events = ['CronCreate', 'ScheduleWakeup', 'PushNotification', 'CronList', 'EnterWorktree', 'ExitWorktree'];
const none = new Set<string>();
export function groupedEvent(step?: Step) {
  if (step?.type !== 'single') return;
  const { unit } = step;
  const { part } = unit;
  if (part.type === 'tool-call' && events.includes(part.toolName) && resolveToolStatus(part, none) === 'success')
    return { unit, part };
}
export function EventRun({ steps }: { steps: readonly Step[] }) {
  const items = steps.map((step) => groupedEvent(step)!);
  const schedules = items.filter(
    ({ part }) => part.toolName === 'CronCreate' || part.toolName === 'ScheduleWakeup',
  ).length;
  const notices = items.filter(({ part }) => part.toolName === 'PushNotification').length;
  const other = items.length - schedules - notices;
  const label = [
    schedules && 'Set ' + schedules + ' schedule' + (schedules === 1 ? '' : 's'),
    notices && (notices === 1 ? 'Notified you' : notices + ' notifications'),
    other && other + (schedules || notices ? ' more' : '') + ' event' + (other === 1 ? '' : 's'),
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <MarkerPill
      rowKey={'events:' + steps[0]!.key}
      testId={'chat-events-' + items[0]!.part.toolCallId}
      label={label}
      icon={List}
      activityGroup={items.map(({ part }) => part.toolCallId).join(' ')}
    >
      {items.map(({ unit, part }) => (
        <EventMarker key={unit.key} unit={unit} part={part} listed />
      ))}
    </MarkerPill>
  );
}
