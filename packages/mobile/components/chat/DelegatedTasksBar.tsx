import { useMemo, useState } from 'react';
import { Pressable } from 'react-native';
import { Text } from '../ui/text';
import { useColorScheme } from 'nativewind';
import { ChevronRight, ListChecks } from 'lucide-react-native';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { useChatsStore } from '../../store/chats';
import { countTasks, taskChipLabel } from '../../lib/delegation';
import { delegatedTasksOf } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { DelegatedTasksSheet } from './DelegatedTasksSheet';

/**
 * Under the chat header: a one-line summary of the tasks this chat delegated
 * (`2 tasks running · 1 waiting`) that opens the task sheet. Renders nothing for
 * a chat that never delegated, including on daemons that predate delegation.
 */
export function DelegatedTasksBar({ chatId }: { chatId: string }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const chats = useChatsStore((s) => s.chats);
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => delegatedTasksOf(chats.map(chatToSessionItem), chatId), [chats, chatId]);

  if (rows.length === 0) return null;

  return (
    <>
      <Pressable
        testID="chat-tasks-bar"
        accessibilityRole="button"
        accessibilityLabel="Delegated tasks"
        onPress={() => setOpen(true)}
        className="flex-row items-center"
        style={{
          gap: 7,
          paddingHorizontal: 16,
          paddingVertical: 8,
          backgroundColor: t.raised,
          borderBottomWidth: 0.5,
          borderBottomColor: t.border,
        }}
      >
        <ListChecks size={14} color={t.text3} />
        <Text style={{ flex: 1, color: t.text2, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>
          {taskChipLabel(countTasks(rows))}
        </Text>
        <ChevronRight size={14} color={t.text4} />
      </Pressable>
      <DelegatedTasksSheet visible={open} onClose={() => setOpen(false)} chatId={chatId} rows={rows} />
    </>
  );
}
