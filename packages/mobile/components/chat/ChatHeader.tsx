import { memo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from 'nativewind';
import { ChevronLeft, Play, Search } from 'lucide-react-native';
import { router } from 'expo-router';
import type { Chat } from '@qlan-ro/mainframe-types';
import { MV_LIGHT, MV_DARK } from '../../theme/tokens';
import { Spin } from '../ui/spin';
import { ChatWorktreeLine } from './ChatWorktreeLine';
import { useChatsStore } from '../../store/chats';
import { backHref } from '../../lib/delegation';

interface ChatHeaderProps {
  chat: Chat | undefined;
  isWorking: boolean;
  openedTask?: boolean;
  /** Overrides the chat title — used for an unsaved draft that has no chat yet. */
  title?: string;
  /** Opens find in chat; the button is hidden when the daemon cannot search the whole transcript. */
  onSearch?: () => void;
}

function ChromeBtn({
  icon: Icon,
  color,
  onPress,
  testID,
  label,
}: {
  icon: typeof Play;
  color: string;
  onPress?: () => void;
  testID: string;
  label: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="h-11 w-11 items-center justify-center"
    >
      <Icon color={color} size={19} />
    </Pressable>
  );
}

const BUTTON_SIZE = 44;
const SIDE_PADDING = 8;

export const ChatHeader = memo(function ChatHeader({ chat, isWorking, title, onSearch, openedTask }: ChatHeaderProps) {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const back = useChatsStore((s) => backHref(chat, s.chats));
  const actionWidth = BUTTON_SIZE * (onSearch ? 2 : 1);
  const pending = useChatsStore((s) => chat !== undefined && s.pendingPermissions.has(chat.id));
  const waiting = pending || chat?.displayStatus === 'waiting';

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
        <View style={{ width: actionWidth }}>
          <Pressable
            testID="chat-header-back"
            onPress={() => {
              if (openedTask && router.canGoBack()) router.back();
              else router.dismissTo(back);
            }}
            accessibilityRole="button"
            accessibilityLabel="Back"
            className="h-11 w-11 items-center justify-center"
          >
            <ChevronLeft size={24} strokeWidth={2.5} color={t.accentInk} />
          </Pressable>
        </View>

        <View testID="chat-header-title" pointerEvents="none" className="min-w-0 flex-1 items-center px-1">
          <View className="flex-row items-center" style={{ gap: 6 }}>
            {waiting ? (
              <View
                accessible
                accessibilityLabel="Waiting on you"
                style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: t.amber }}
              />
            ) : isWorking ? (
              <Spin size={14} color={t.live} />
            ) : null}
            <Text numberOfLines={1} style={{ color: t.text, fontSize: 17, fontWeight: '600', flexShrink: 1 }}>
              {title ?? chat?.title ?? (openedTask ? 'Delegated task' : 'Untitled session')}
            </Text>
          </View>
          <ChatWorktreeLine chat={chat} />
        </View>

        <View className="flex-row items-center" style={{ width: actionWidth }}>
          {onSearch ? (
            <ChromeBtn
              testID="chat-header-search"
              label="Find in chat"
              icon={Search}
              color={t.accentInk}
              onPress={onSearch}
            />
          ) : null}
          <ChromeBtn
            testID="chat-header-sandbox"
            label="Sandbox"
            icon={Play}
            color={t.accentInk}
            onPress={() => {
              if (chat?.projectId) {
                router.push({ pathname: '/sandbox', params: { projectId: chat.projectId } });
              }
            }}
          />
        </View>
      </View>
    </View>
  );
});
