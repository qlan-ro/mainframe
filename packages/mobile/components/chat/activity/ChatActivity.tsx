import type { Chat } from '@qlan-ro/mainframe-types';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { delegatedTasksOf } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { activeTasks, taskActivity } from '../../../lib/delegation';
import { useChatsStore } from '../../../store/chats';
import { useTranscriptHost } from '../embed/TranscriptHost';
import { QueueHeadAction } from '../composer/QueueHeadAction';
import { HiddenResults, ActivityOpen, TrayCard, TrayHeader, TrayList, useTrayTheme } from './ComposerTray';

export function ChatActivity({
  chatId,
  writable,
  children,
}: {
  chatId: string;
  writable: boolean;
  children: ReactNode;
}) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  const chats = useChatsStore((s) => s.chats);
  const { state } = useTranscriptHost();
  const theme = useTrayTheme();
  const { combine, queue, label, needs } = activitySummary(
    chatId,
    chats,
    state,
    writable && state.chatId === chatId,
    hidden,
  );
  if (!combine) return <HiddenResults.Provider value={{ hidden, setHidden }}>{children}</HiddenResults.Provider>;
  return (
    <TrayCard testID="chat-activity" shrinking>
      <View className="flex-row items-center">
        <View className="flex-1">
          <TrayHeader
            icon={null}
            label={label}
            labelColor={needs ? theme.amber : theme.text2}
            expanded={open}
            onToggle={() => setOpen(!open)}
            toggleTestID="chat-activity-toggle"
            accessibilityLabel={open ? 'Hide activity' : 'Show activity'}
          />
        </View>
        {queue[0] && <QueueHeadAction chatId={chatId} head={queue[0]} />}
      </View>

      {open && (
        <TrayList>
          <HiddenResults.Provider value={{ hidden, setHidden }}>
            <ActivityOpen.Provider value>{children}</ActivityOpen.Provider>
          </HiddenResults.Provider>
        </TrayList>
      )}
    </TrayCard>
  );
}

function activitySummary(
  chatId: string,
  chats: Chat[],
  state: ReturnType<typeof useTranscriptHost>['state'],
  current: boolean,
  hidden: ReadonlySet<string>,
) {
  const tasks = activeTasks(delegatedTasksOf(chats.map(chatToSessionItem), chatId));
  const entries = chats.find((c) => c.id === chatId)?.agentOutbox ?? [];
  const queue = current ? state.queueRows : [];
  const held = current ? state.heldRows.length : 0;
  const stalled = entries.filter(
    (e) => e.systemOriginated && e.delivery === 'stalled' && !hidden.has(e.entryId),
  ).length;
  const messages = entries.filter((e) => !e.systemOriginated).length;
  const waiting = tasks.filter((t) => taskActivity(t) === 'waiting').length;
  const running = tasks.length - waiting;
  const needs = waiting + stalled + held;
  const label = [
    needs && `${needs} ${needs === 1 ? 'needs' : 'need'} you`,
    running && `${running} running`,
    messages && `${messages} held`,
    queue.length && `${queue.length} queued`,
  ]
    .filter(Boolean)
    .join(' · ');
  const combine = tasks.length + stalled + messages > 0;
  return { combine, queue, label, needs };
}
