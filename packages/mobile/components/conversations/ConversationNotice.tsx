import { router } from 'expo-router';
import { View } from 'react-native';
import { Btn } from '../ui/btn';
import { NavBar } from '../ui/nav-bar';
import { Text } from '../ui/text';

interface Props {
  title?: string;
  message: string;
  action?: string;
  onAction?: () => void;
}

/** A link that started the app left nothing to go back to. */
export const leave = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/projects'));

export function ConversationNotice({ title = 'Conversation', message, action = 'Retry', onAction }: Props) {
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back title={title} testID="conversation-nav" onBackPress={leave} />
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
