import { useEffect, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useUniwind } from 'uniwind';
import { waitingTasks } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { getEnvKeys, getPendingRequest } from '../../lib/api';
import { peekChat, peekRequest, type SessionPeek } from '../../lib/session-peek';
import { useChatsStore } from '../../store/chats';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { rowState, type SessionRowVM } from '../SessionRow';
import { Spin } from '../ui/spin';
import { Text } from '../ui/text';

type Shown = SessionPeek | 'loading' | 'failed';

async function readRequest(chatId: string): Promise<SessionPeek> {
  const request = await getPendingRequest(chatId);
  if (request) return peekRequest(request);
  const [key] = await getEnvKeys(chatId);
  if (key) return { text: [`Fill in ${key.name}`] };
  for (const task of waitingTasks(useChatsStore.getState().chats.map(chatToSessionItem), chatId)) {
    const [needed] = await getEnvKeys(task.chatId);
    if (needed) return { text: [`Fill in ${needed.name}`, `For ${task.row.title}`] };
  }
  return { text: [] };
}

/** What the session waits for comes from its worker; everything else the list already holds. */
function usePeek(session: SessionRowVM): Shown {
  const chat = useChatsStore((s) => s.chats.find(({ id }) => id === session.id));
  const [asked, setAsked] = useState<Shown>('loading');
  const asks = session.attention === true;
  useEffect(() => {
    if (!asks) return;
    let open = true;
    readRequest(session.id).then(
      (peek) => open && setAsked(peek),
      () => open && setAsked('failed'),
    );
    return () => void (open = false);
  }, [asks, session.id]);
  if (session.unsent) return { text: [session.unsent.text] };
  if (asks && (typeof asked === 'string' || asked.text.length > 0)) return asked;
  return chat ? peekChat(chat, session.failed === true) : { text: [] };
}

function Body({ peek }: { peek: Shown }) {
  if (peek === 'loading') return <Spin size={16} />;
  if (peek === 'failed') return <Text className="text-mv-16 text-mv-text-2">Couldn’t get what it asks.</Text>;
  return (
    <>
      {peek.text.map((part, index) => (
        <Text key={index} className="text-mv-16 leading-6 text-mv-text">
          {part}
        </Text>
      ))}
      {peek.options?.map((option, index) => (
        <View key={index} className="flex-row gap-3">
          <Text className="text-mv-16 text-mv-text-3">{index + 1}</Text>
          <Text className="min-w-0 flex-1 text-mv-16 text-mv-text">{option}</Text>
        </View>
      ))}
    </>
  );
}

export function SessionPeekCard({ session, onOpen }: { session: SessionRowVM; onOpen: () => void }) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  const { height } = useWindowDimensions();
  const [tall, setTall] = useState(false);
  const peek = usePeek(session);
  const state = rowState(session, t);
  const maxHeight = height * 0.42;
  return (
    <Pressable
      testID="session-peek"
      accessibilityRole="button"
      accessibilityHint="Opens the session"
      onPress={onOpen}
      className="overflow-hidden rounded-r13 bg-mv-content"
      style={{ maxHeight }}
    >
      <View
        className="gap-3 px-5 py-4"
        onLayout={({ nativeEvent }) => setTall(nativeEvent.layout.height > maxHeight)}
        style={{ flexShrink: 0 }}
      >
        <View className="gap-1">
          <Text className="text-mv-17 font-semibold text-mv-text">{session.title}</Text>
          <View className="flex-row items-center gap-1.5">
            {!state && session.unread ? <View className="size-2 rounded-full bg-mv-accent" /> : null}
            <Text className="shrink text-mv-14 text-mv-text-3">
              {state || session.unread ? (
                <Text className="font-semibold" style={{ color: state?.color ?? t.text }}>
                  {state?.word ?? 'New answer'}
                  {'\u00a0 '}
                </Text>
              ) : null}
              {[session.time, session.project ?? 'No project'].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>
        <Body peek={peek} />
      </View>
      {tall ? (
        <View
          pointerEvents="none"
          className="absolute inset-x-0 bottom-0 h-12"
          style={{ experimental_backgroundImage: `linear-gradient(to bottom, ${t.content}00, ${t.content})` }}
        />
      ) : null}
    </Pressable>
  );
}
