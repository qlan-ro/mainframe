import type { Step } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import type { MessageSlice, TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { resolveToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { inlinePreviewReference } from './inline-preview-reference';
import type { LiveChildren } from './live-children';
import { MarkerPill } from '../../tools/markers/MarkerPill';
import { EventMarker, MARKER_ICONS } from '../../tools/markers/EventMarker';

const ICON_OF: Record<string, keyof typeof MARKER_ICONS> = {
  CronCreate: 'cron-create',
  ScheduleWakeup: 'wakeup',
  PushNotification: 'notification',
  CronList: 'cron-list',
  EnterWorktree: 'worktree-enter',
  ExitWorktree: 'worktree-leave',
};
const events = Object.keys(ICON_OF);
const none = new Set<string>();
export function groupedEvent(step?: Step) {
  if (step?.type !== 'single') return;
  const { unit } = step;
  const { part } = unit;
  if (part.type === 'tool-call' && events.includes(part.toolName) && resolveToolStatus(part, none) === 'success')
    return { unit, part };
}
/** Three events or more, from `start` on, with nothing but `hidden` steps between them. */
export function eventRunFrom(steps: readonly Step[], start: number, hidden: (step: Step) => boolean): Step[] {
  const run: Step[] = [];
  for (let at = start; at < steps.length; at++) {
    const step = steps[at]!;
    if (groupedEvent(step)) run.push(step);
    else if (!run.length || !hidden(step)) break;
  }
  return run.length >= 3 ? run : [];
}

/** Whether folded work draws nothing for the step: not an event, an answer, a watched monitor or a shown preview. */
export function foldsAway(slice: MessageSlice, watched: string, step: Step): boolean {
  if (step.type === 'group') return true;
  const { unit } = step;
  if (!slice.work.includes(unit)) return false;
  if (unit.part.type !== 'tool-call') return true;
  if (watched.split(' ').includes(unit.part.toolCallId)) return false;
  return (
    toolKind(unit.part.toolName) !== 'html-preview' ||
    !inlinePreviewReference(unit.part, resolveToolStatus(unit.part, none))
  );
}

/** The monitors that stay out of the folded work: those still watching, and those that failed after their call returned. */
export function watchedMonitors(slice: MessageSlice, { background }: LiveChildren, { completions }: TurnModel): string {
  if (!background.size && !completions.size) return '';
  return slice.work
    .flatMap(({ part }) => (part.type === 'tool-call' && part.toolName === 'Monitor' ? [part.toolCallId] : []))
    .filter((call) => background.has(call) || completions.get(call)?.status === 'failed')
    .join(' ');
}

export function EventRun({ steps }: { steps: readonly Step[] }) {
  const items = steps.map((step) => groupedEvent(step)!);
  const schedules = items.filter(
    ({ part }) => part.toolName === 'CronCreate' || part.toolName === 'ScheduleWakeup',
  ).length;
  const notices = items.filter(({ part }) => part.toolName === 'PushNotification').length;
  const other = items.length - schedules - notices;
  // The one its words begin with.
  const names = items.map(({ part }) => part.toolName);
  const lead = events.find((name) => names.includes(name))!;
  const label = [
    schedules && 'Set ' + schedules + ' schedule' + (schedules === 1 ? '' : 's'),
    notices && (notices === 1 ? (schedules ? 'notified you' : 'Notified you') : notices + ' notifications'),
    other && other + (schedules || notices ? ' more' : '') + ' event' + (other === 1 ? '' : 's'),
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <MarkerPill
      rowKey={'events:' + steps[0]!.key}
      testId={'chat-events-' + items[0]!.part.toolCallId}
      label={label}
      icon={MARKER_ICONS[ICON_OF[lead]!]}
      activityGroup={items.map(({ part }) => part.toolCallId).join(' ')}
    >
      {items.map(({ unit, part }) => (
        <EventMarker key={unit.key} unit={unit} part={part} listed />
      ))}
    </MarkerPill>
  );
}
