import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { X } from 'lucide-react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { chatToThreadCustom } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { restartedSessions } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import { useChatName } from '../../lib/bot-names';
import { continueChat } from '../../lib/api';
import { useChatsStore } from '../../store/chats';
import { useServersStore } from '../../store/servers';
import { showToast } from '../../store/toast';
import { useTrayTheme } from '../chat/activity/ComposerTray';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';

/** The restart of each computer whose card was closed or answered. */
const useSettledRestart = create<Record<string, number>>()(
  persist(() => ({}), { name: 'settled-restart', storage: createJSONStorage(() => AsyncStorage) }),
);

/** After a restart: the sessions it cut off, and one button that continues them all. */
export function RestartCard() {
  const t = useTrayTheme();
  const computer = useServersStore((s) => s.activeId) ?? '';
  const settledAt = useSettledRestart((s) => s[computer] ?? 0);
  const chats = useChatsStore((s) => s.chats);
  const nameOf = useChatName();
  const [sending, setSending] = useState(false);
  const { at, sessions } = useMemo(() => {
    const items = chats.map((chat) => {
      const status = chat.status === 'archived' ? ('archived' as const) : ('regular' as const);
      return { id: chat.id, title: nameOf(chat), status, custom: chatToThreadCustom(chat).custom };
    });
    return restartedSessions(items, settledAt);
  }, [chats, settledAt, nameOf]);
  if (!sessions.length) return null;
  const settle = () => useSettledRestart.setState({ [computer]: at });

  async function continueAll() {
    setSending(true);
    const answers = await Promise.allSettled(sessions.map(({ id }) => continueChat(id)));
    const failed = answers.filter(({ status }) => status === 'rejected').length;
    if (failed) showToast(failed === 1 ? 'One session couldn’t continue' : `${failed} sessions couldn’t continue`);
    setSending(false);
    settle();
  }

  return (
    <View
      testID="restart-card"
      className="mx-4 mt-2.5 rounded-xl border-hairline border-mv-border bg-mv-content"
      style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}
    >
      <View className="flex-row items-start" style={{ gap: 8 }}>
        <Text style={{ flex: 1, color: t.text, fontSize: 15, fontWeight: '600' }}>
          Mainframe restarted and stopped {sessions.length === 1 ? 'a session' : `${sessions.length} sessions`}
        </Text>
        <Pressable
          testID="restart-card-close"
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={12}
          onPress={settle}
        >
          <X size={17} color={t.text3} />
        </Pressable>
      </View>
      <Text numberOfLines={4} style={{ color: t.text2, fontSize: 14, lineHeight: 20 }}>
        {sessions.map(({ title }) => title).join('\n')}
      </Text>
      <View className="flex-row justify-end">
        <Btn small kind="tinted" testID="restart-card-continue" disabled={sending} onPress={() => void continueAll()}>
          {sending ? 'Continuing…' : sessions.length === 1 ? 'Continue' : 'Continue all'}
        </Btn>
      </View>
    </View>
  );
}
