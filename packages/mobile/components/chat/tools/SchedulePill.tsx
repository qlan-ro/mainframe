import { View, ScrollView } from 'react-native';
import { Text } from '../../ui/text';
import { useColorScheme } from 'nativewind';
import { AlarmClock, CalendarClock, CalendarX, CalendarDays, Activity } from 'lucide-react-native';
import { MV_LIGHT, MV_DARK, MV_MONO } from '../../../theme/tokens';
import { Pill } from './Pill';
import type { ToolCallProps } from './shared';

type ScheduleTool = 'ScheduleWakeup' | 'CronCreate' | 'CronDelete' | 'CronList' | 'Monitor';

interface Props extends ToolCallProps {
  toolName: ScheduleTool;
}

function formatDelay(s: number): string {
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r > 0 ? `${m}m ${r}s` : `${m}m`;
}

function parseResult(result: unknown): { content: string; obj: unknown } {
  const content = typeof result === 'string' ? result : ((result as { content?: string } | undefined)?.content ?? '');
  try {
    return { content, obj: JSON.parse(content) };
  } catch {
    return { content, obj: null };
  }
}

const ICONS: Record<ScheduleTool, typeof AlarmClock> = {
  ScheduleWakeup: AlarmClock,
  CronCreate: CalendarClock,
  CronDelete: CalendarX,
  CronList: CalendarDays,
  Monitor: Activity,
};

export function SchedulePill({ toolName, args, result, isError }: Props) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const Icon = ICONS[toolName];
  const pending = result === undefined;
  const errored = !pending && (!!isError || (typeof result === 'object' && (result as { isError?: boolean })?.isError));
  const { obj, content } = parseResult(result);

  let labelText = '';
  let labelAccent = '';
  let labelSuffix = '';

  if (errored) {
    labelText = `Failed: ${toolName}`;
  } else if (pending) {
    if (toolName === 'ScheduleWakeup') labelText = 'Scheduling wakeup…';
    else if (toolName === 'CronCreate') labelText = 'Creating schedule…';
    else if (toolName === 'CronDelete') labelText = 'Removing schedule…';
    else if (toolName === 'CronList') labelText = 'Listing schedules…';
    else if (toolName === 'Monitor') {
      labelText = 'Monitoring: ';
      labelAccent = String(args.description ?? args.command ?? '');
    }
  } else if (toolName === 'ScheduleWakeup') {
    const delay = Number(args.delaySeconds ?? 0);
    const reason = String(args.reason ?? '');
    labelText = 'Will resume in ';
    labelAccent = formatDelay(delay);
    if (reason) labelSuffix = ` · ${reason}`;
  } else if (toolName === 'CronCreate') {
    const o = obj as Record<string, unknown> | null;
    const human = String(o?.humanSchedule ?? args.cron ?? '');
    const recurring = (o?.recurring ?? args.recurring) as boolean | undefined;
    const durable = o?.durable as boolean | undefined;
    labelText = 'Scheduled: ';
    labelAccent = human;
    labelSuffix = ` · ${recurring ? 'recurring' : 'one-shot'}${durable === false ? ' · session-only' : ''}`;
  } else if (toolName === 'CronDelete') {
    labelText = 'Removed schedule · ';
    labelAccent = String(args.id ?? '');
  } else if (toolName === 'CronList') {
    const jobs = Array.isArray(obj) ? obj : [];
    labelText = 'Listed ';
    labelAccent = String(jobs.length);
    labelSuffix = ` scheduled job${jobs.length === 1 ? '' : 's'}`;
  } else if (toolName === 'Monitor') {
    labelText = 'Stopped monitoring: ';
    labelAccent = String(args.description ?? args.command ?? '');
  }

  let body: React.ReactNode = null;
  if (toolName === 'CronList' && !pending && !errored) {
    const jobs = Array.isArray(obj) ? (obj as Record<string, unknown>[]) : [];
    if (jobs.length > 0) {
      body = (
        <ScrollView style={{ maxHeight: 300 }}>
          {jobs.map((j) => (
            <View key={String(j.id ?? '')} style={{ marginBottom: 4 }}>
              <Text style={{ color: t.text3, fontFamily: MV_MONO, fontSize: 11 }}>
                {'• '}
                <Text style={{ color: t.accent }}>{String(j.id ?? '')}</Text> {String(j.humanSchedule ?? j.cron ?? '')}{' '}
                {'('}
                {j.recurring ? 'recurring' : 'one-shot'}
                {j.durable === false ? ', session-only' : ''}
                {')'}
              </Text>
              {j.prompt ? (
                <Text style={{ color: t.text3, fontFamily: MV_MONO, fontSize: 11, paddingLeft: 12 }}>
                  {'prompt: '}
                  {String(j.prompt)}
                </Text>
              ) : null}
            </View>
          ))}
        </ScrollView>
      );
    }
  } else if (toolName === 'Monitor' && !pending && !errored && content) {
    body = (
      <ScrollView style={{ maxHeight: 300 }}>
        <Text style={{ color: t.text3, fontFamily: MV_MONO, fontSize: 11 }}>{content}</Text>
      </ScrollView>
    );
  }

  return (
    <Pill variant={errored ? 'error' : 'default'} body={body}>
      <Icon size={12} color={t.text3} />
      <Text style={{ color: t.text2, fontSize: 12.5, fontWeight: '500', flexShrink: 1 }}>
        {labelText}
        {labelAccent ? <Text style={{ color: t.accent }}>{labelAccent}</Text> : null}
        {labelSuffix}
      </Text>
    </Pill>
  );
}
