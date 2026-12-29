import { useState } from 'react';
import { Pressable } from 'react-native';
import { router } from 'expo-router';
import { ChevronRight, ListChecks } from 'lucide-react-native';
import { FadingName } from '../ui/fading-name';
import { Text } from '../ui/text';
import { activeTasksLabel, taskActivity } from '../../lib/delegation';
import type { DelegatedTaskRow } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { AllTasks } from './AllTasks';
import { useActiveTasks } from './activity/useActiveTasks';
import {
  TRAY_END,
  TRAY_ICON,
  TRAY_ROW_HEIGHT,
  TRAY_TEXT_INSET,
  TrayCard,
  TrayHeader,
  useTrayTheme,
} from './activity/ComposerTray';

function TaskRow({ row }: { row: DelegatedTaskRow }) {
  const t = useTrayTheme();
  const waiting = taskActivity(row) === 'waiting';
  return (
    <Pressable
      testID={`active-task-row-${row.taskId}`}
      accessibilityRole="button"
      accessibilityLabel={`Open ${row.title}`}
      onPress={() => router.push(`/chat/${row.itemId}`)}
      className="flex-row items-center"
      style={{ gap: 6, minHeight: TRAY_ROW_HEIGHT, paddingLeft: TRAY_TEXT_INSET, paddingRight: TRAY_END - 4 }}
    >
      <FadingName fill surface="card" style={{ color: t.text, fontSize: 15 }}>
        {row.title}
      </FadingName>
      <Text style={{ color: waiting ? t.amber : t.text3, fontSize: 14, fontWeight: waiting ? '600' : '400' }}>
        {waiting ? 'waiting for you' : 'running'}
      </Text>
      <ChevronRight size={16} color={t.text4} />
    </Pressable>
  );
}

/**
 * Above the composer: the tasks this chat delegated that are still open, folded
 * to one line. Finished tasks stay out; the sheet behind "All tasks" lists them.
 */
export function ActiveTasksStrip({ chatId }: { chatId: string }) {
  const t = useTrayTheme();
  const [expanded, setExpanded] = useState(false);
  const { all, open } = useActiveTasks(chatId);
  if (open.length === 0) return null;
  const anyWaiting = open.some((row) => taskActivity(row) === 'waiting');

  return (
    <TrayCard testID="chat-tasks-strip">
      <TrayHeader
        icon={<ListChecks size={TRAY_ICON} color={anyWaiting ? t.amber : t.text3} />}
        label={activeTasksLabel(open)}
        labelTestID="chat-tasks-summary"
        action={expanded && <AllTasks chatId={chatId} rows={all} />}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        toggleTestID="chat-tasks-toggle"
        accessibilityLabel={expanded ? 'Hide delegated tasks' : 'Show delegated tasks'}
      />
      {expanded && open.map((row) => <TaskRow key={row.taskId} row={row} />)}
    </TrayCard>
  );
}
