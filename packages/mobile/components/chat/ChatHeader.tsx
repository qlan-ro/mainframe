import { OpenedConversation } from '../conversations/OpenedConversation';
import { memo, useContext } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { router } from 'expo-router';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { BackButton, HeaderFrame, ParentLine, useHeaderTheme } from './HeaderFrame';
import { BotTitle } from './BotTitle';
import { ChatBot } from './chat-bot';
import { SessionMenu } from './SessionMenu';
import { Spin } from '../ui/spin';
import { ChatWorktreeLine } from './ChatWorktreeLine';
import { useChatsStore } from '../../store/chats';
import { useProjectsStore } from '../../store/projects';
import { useChatName } from '../../lib/bot-names';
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

export const ChatHeader = memo(function ChatHeader(props: ChatHeaderProps) {
  const { chat, onSearch, openedTask, fromChat, readOnly } = props;
  const opened = useContext(OpenedConversation);
  const bot = useContext(ChatBot);
  const listed = useProjectsStore((s) => s.projects.find(({ id }) => !chat?.noProject && id === chat?.projectId)?.name);
  const project = opened ? opened.project : listed;
  const t = useHeaderTheme();
  const back = useChatsStore((s) => backHref(chat, s.chats));
  const nameOf = useChatName();
  const parentChat = useChatsStore((s) =>
    chat?.delegation ? s.chats.find((c) => c.id === chat.parentChatId) : undefined,
  );
  const session = !readOnly && !props.shared ? writableSession(opened, chat) : undefined;
  const menuChat = openedTask || (opened && !session) ? undefined : chat;

  return (
    <HeaderFrame
      left={
        <BackButton
          onPress={() => {
            if ((fromChat || opened) && router.canGoBack()) router.back();
            else router.dismissTo(back);
          }}
        />
      }
      right={!bot && <SessionMenu key={chat?.id} chat={menuChat} onSearch={onSearch} />}
    >
      {bot ? (
        <BotTitle
          key={chat?.id}
          name={bot.name}
          face={bot.face}
          subtitle={opened?.subtitle}
          {...{ project, chat, readOnly, onSearch }}
        />
      ) : (
        headerTitle(props, parentChat && nameOf(parentChat), opened, session, t)
      )}
    </HeaderFrame>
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
  parent: string | null | undefined,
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
          {opened?.title ?? title ?? chat?.title ?? (openedTask ? 'Sub-agent' : 'Untitled session')}
        </Text>
      </View>
      {opened && !session ? (
        <Text numberOfLines={2} className="text-center text-mv-13 text-mv-text-2">
          {opened.subtitle}
        </Text>
      ) : parent ? (
        <ParentLine title={parent} />
      ) : (
        <ChatWorktreeLine chat={chat} session={session} />
      )}
    </View>
  );
}
