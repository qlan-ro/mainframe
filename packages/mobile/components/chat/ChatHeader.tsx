import { memo } from 'react';
import { View, Pressable, Platform } from 'react-native';
import { Text } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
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
}: {
  icon: typeof Play;
  color: string;
  onPress?: () => void;
  testID: string;
}) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      hitSlop={7}
      style={{
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: t.chipBg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon color={color} size={15} />
    </Pressable>
  );
}

// The title is centred over the whole bar, so it clears the wider side on both sides:
// bar padding (10) + cluster padding (4) + one 30pt chrome button per action, 8pt apart.
const CHROME_BTN = 30;
const CHROME_GAP = 8;
const SIDE_PAD = 14;

/** Symmetric title inset that clears `actions` trailing chrome buttons (min 52, the back button side). */
export function titleInset(actions: number): number {
  return Math.max(52, SIDE_PAD + actions * CHROME_BTN + (actions - 1) * CHROME_GAP + 8);
}

export const ChatHeader = memo(function ChatHeader({ chat, isWorking, title, onSearch }: ChatHeaderProps) {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const back = useChatsStore((s) => backHref(chat, s.chats));
  const inset = titleInset(onSearch ? 2 : 1);

  const bar = (
    <View
      style={{
        paddingTop: insets.top + 6,
        backgroundColor: t.glass,
        borderBottomWidth: 0.5,
        borderBottomColor: t.border,
      }}
    >
      <View className="min-h-11 flex-row items-center justify-between px-2.5">
        <Pressable
          testID="chat-header-back"
          onPress={() => router.dismissTo(back)}
          hitSlop={10}
          className="px-1.5 py-1.5"
        >
          <ChevronLeft size={24} strokeWidth={2.5} color={t.accent} />
        </Pressable>

        <View
          testID="chat-header-title"
          pointerEvents="none"
          className="absolute items-center"
          style={{ left: inset, right: inset }}
        >
          <View className="flex-row items-center" style={{ gap: 6 }}>
            {isWorking ? <Spin size={14} /> : null}
            <Text numberOfLines={1} style={{ color: t.text, fontSize: 17, fontWeight: '600', flexShrink: 1 }}>
              {title ?? chat?.title ?? 'Untitled session'}
            </Text>
          </View>
          <ChatWorktreeLine chat={chat} />
        </View>

        <View className="flex-row items-center gap-2 pr-1">
          {onSearch ? (
            <ChromeBtn testID="chat-header-search" icon={Search} color={t.accent} onPress={onSearch} />
          ) : null}
          <ChromeBtn
            testID="chat-header-sandbox"
            icon={Play}
            color={t.accent}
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

  if (Platform.OS !== 'ios') return bar;
  return (
    <BlurView intensity={40} tint={colorScheme === 'dark' ? 'dark' : 'light'} className="overflow-hidden">
      {bar}
    </BlurView>
  );
});
