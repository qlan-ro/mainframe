import { useState } from 'react';
import { Pressable } from 'react-native';
import type { DelegatedTaskRow } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { Text } from '../ui/text';
import { TRAY_ROW_HEIGHT, useTrayTheme } from './activity/ComposerTray';
import { DelegatedTasksSheet } from './DelegatedTasksSheet';

/** The way from the open tasks to all of them, finished ones included. */
export function AllTasks({ chatId, rows }: { chatId: string; rows: DelegatedTaskRow[] }) {
  const t = useTrayTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        testID="chat-tasks-all"
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={{ minHeight: TRAY_ROW_HEIGHT, paddingHorizontal: 8, justifyContent: 'center' }}
      >
        <Text style={{ color: t.accentInk, fontSize: 15, fontWeight: '500' }}>All sub-agents</Text>
      </Pressable>
      <DelegatedTasksSheet visible={open} onClose={() => setOpen(false)} chatId={chatId} rows={rows} />
    </>
  );
}
