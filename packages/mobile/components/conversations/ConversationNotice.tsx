import { router } from 'expo-router';
import { View } from 'react-native';
import { Btn } from '../ui/btn';
import { NavBar } from '../ui/nav-bar';
import { Text } from '../ui/text';

interface Props {
  message: string;
  action?: string;
  onAction?: () => void;
}

export function ConversationNotice({ message, action = 'Retry', onAction }: Props) {
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back title="Conversation" testID="conversation-nav" onBackPress={() => router.back()} />
      <View className="flex-1 items-center justify-center gap-4 px-6">
        <Text accessibilityRole="alert" className="text-center text-mv-16 text-mv-text">
          {message}
        </Text>
        {onAction && (
          <Btn kind="tinted" small testID="conversation-action" onPress={onAction}>
            {action}
          </Btn>
        )}
      </View>
    </View>
  );
}
