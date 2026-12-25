import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { ChevronRight, ListChecks } from 'lucide-react-native';
import { Text } from '../ui/text';
import { useChatsStore } from '../../store/chats';
import { activeTasks, activeTasksLabel, taskActivity } from '../../lib/delegation';
import {
  delegatedTasksOf,
  type DelegatedTaskRow,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { DelegatedTasksSheet } from './DelegatedTasksSheet';
import { useContext } from 'react';
import {
  ActivityOpen,
  TRAY_ROW_HEIGHT,
  TrayCard,
  TrayDivider,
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
      style={{ gap: 8, minHeight: TRAY_ROW_HEIGHT, paddingHorizontal: 12 }}
    >
      <Text numberOfLines={1} style={{ flex: 1, color: t.text, fontSize: 14 }}>
        {row.title}
      </Text>
      <Text style={{ color: waiting ? t.amber : t.text3, fontSize: 12.5, fontWeight: waiting ? '600' : '400' }}>
        {waiting ? 'waiting for you' : 'running'}
      </Text>
      <ChevronRight size={14} color={t.text4} />
    </Pressable>
  );
}

/**
 * Above the composer: the tasks this chat delegated that are still open, folded
 * to one line. Finished tasks stay out; the sheet behind "All tasks" lists them.
 */
export function ActiveTasksStrip({ chatId }: { chatId: string }) {
  const t = useTrayTheme();
  const chats = useChatsStore((s) => s.chats);
  const [local, setExpanded] = useState(false);
  const expanded = useContext(ActivityOpen) ?? local;
  const [sheetOpen, setSheetOpen] = useState(false);
  const rows = useMemo(() => delegatedTasksOf(chats.map(chatToSessionItem), chatId), [chats, chatId]);
  const open = activeTasks(rows);
  if (open.length === 0) return null;
  const anyWaiting = open.some((row) => taskActivity(row) === 'waiting');

  return (
    <TrayCard testID="chat-tasks-strip">
      <TrayHeader
        icon={<ListChecks size={14} color={anyWaiting ? t.amber : t.text3} />}
        label={activeTasksLabel(open)}
        labelTestID="chat-tasks-summary"
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        toggleTestID="chat-tasks-toggle"
        accessibilityLabel={expanded ? 'Hide delegated tasks' : 'Show delegated tasks'}
      />
      {expanded && (
        <>
          <ScrollView style={{ maxHeight: TRAY_ROW_HEIGHT * 4 }}>
            {open.map((row) => (
              <View key={row.taskId}>
                <TrayDivider />
                <TaskRow row={row} />
              </View>
            ))}
          </ScrollView>
          <TrayDivider />
          <Pressable
            testID="chat-tasks-all"
            accessibilityRole="button"
            onPress={() => setSheetOpen(true)}
            style={{ minHeight: TRAY_ROW_HEIGHT, paddingHorizontal: 12, justifyContent: 'center' }}
          >
            <Text style={{ color: t.accentInk, fontSize: 13, fontWeight: '600' }}>All tasks</Text>
          </Pressable>
        </>
      )}
      <DelegatedTasksSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} chatId={chatId} rows={rows} />
    </TrayCard>
  );
}
