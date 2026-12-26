import { OpenedConversation } from '../conversations/OpenedConversation';
import { memo, useContext } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUniwind } from 'uniwind';
import { ChevronLeft } from 'lucide-react-native';
import { router } from 'expo-router';
import type { Chat } from '@qlan-ro/mainframe-types';
import { MV_LIGHT, MV_DARK } from '../../theme/tokens';
import { SessionMenu } from './SessionMenu';
import { Spin } from '../ui/spin';
import { ChatWorktreeLine } from './ChatWorktreeLine';
import { useChatsStore } from '../../store/chats';
import { backHref } from '../../lib/delegation';

interface ChatHeaderProps {
  chat: Chat | undefined;
  isWorking: boolean;
  openedTask?: boolean;
  readOnly?: boolean;
  shared?: boolean;
  /** Opened from another conversation, which Back returns to. */
  fromChat?: boolean;
  /** Overrides the chat title — used for an unsaved draft that has no chat yet. */
  title?: string;
  /** Opens find in chat; the button is hidden when the daemon cannot search the whole transcript. */
  onSearch?: () => void;
}

const BUTTON_SIZE = 44;
const SIDE_PADDING = 8;

export const ChatHeader = memo(function ChatHeader(props: ChatHeaderProps) {
  const { chat, onSearch, openedTask, fromChat, readOnly } = props;
  const opened = useContext(OpenedConversation);
  const insets = useSafeAreaInsets();
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const back = useChatsStore((s) => backHref(chat, s.chats));
  const session = !readOnly && !props.shared ? writableSession(opened, chat) : undefined;
  const menuChat = openedTask || (opened && !session) ? undefined : chat;

  return (
    <View
      style={{
        paddingTop: insets.top + 6,
        backgroundColor: t.windowBg,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: t.hairline,
      }}
    >
      <View className="min-h-11 flex-row items-center" style={{ paddingHorizontal: SIDE_PADDING }}>
        <View style={{ width: BUTTON_SIZE }}>
          <Pressable
            testID="chat-header-back"
            onPress={() => {
              if ((fromChat || opened) && router.canGoBack()) router.back();
              else router.dismissTo(back);
            }}
            accessibilityRole="button"
            accessibilityLabel="Back"
            className="h-11 w-11 items-center justify-center"
          >
            <ChevronLeft size={24} strokeWidth={2.5} color={t.accentInk} />
          </Pressable>
        </View>

        {headerTitle(props, opened, session, t)}

        <View style={{ width: BUTTON_SIZE }}>
          <SessionMenu key={menuChat?.id} chat={menuChat} onSearch={onSearch} />
        </View>
      </View>
    </View>
  );
});

type Opened = React.ContextType<typeof OpenedConversation>;
function writableSession(opened: Opened, chat?: Chat) {
  const session = opened?.session;
  if (!session || !chat || chat.moved || chat.delegation || chat.status === 'archived') return;
  if (session.chatId === chat.id && session.projectId === chat.projectId) return session;
}

function headerTitle(
  { chat, isWorking, title, openedTask }: ChatHeaderProps,
  opened: Opened,
  session: NonNullable<Opened>['session'],
  t: typeof MV_LIGHT | typeof MV_DARK,
) {
  const waiting = chat?.displayStatus === 'waiting';
  return (
    <View testID="chat-header-title" pointerEvents="none" className="min-w-0 flex-1 items-center px-1">
      <View className="flex-row items-center" style={{ gap: 6 }}>
        {waiting ? (
          <View
            accessible
            accessibilityLabel="Waiting on you"
            style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: t.amber }}
          />
        ) : isWorking ? (
          <View accessible accessibilityLabel="Working">
            <Spin size={14} color={t.live} />
          </View>
        ) : null}
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={{ color: t.text, fontSize: 17, fontWeight: '600', flexShrink: 1 }}
        >
          {opened?.title ?? title ?? chat?.title ?? (openedTask ? 'Delegated task' : 'Untitled session')}
        </Text>
      </View>
      {opened && !session ? (
        <Text numberOfLines={2} className="text-center text-mv-13 text-mv-text-2">
          {opened.subtitle}
        </Text>
      ) : (
        <ChatWorktreeLine chat={chat} session={session} />
      )}
    </View>
  );
}
