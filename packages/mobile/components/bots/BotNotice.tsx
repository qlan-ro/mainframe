import { router } from 'expo-router';
import { View } from 'react-native';
import { Btn } from '../ui/btn';
import { NavBar } from '../ui/nav-bar';
import { Text } from '../ui/text';

export function BotNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back title="Bots" testID="bot-nav" onBackPress={() => router.back()} />
      <View className="flex-1 items-center justify-center gap-4 px-6">
        <Text accessibilityRole="alert" className="text-center text-mv-16 text-mv-text">
          {message}
        </Text>
        {onRetry && (
          <Btn kind="tinted" small testID="bot-retry" onPress={onRetry}>
            Retry
          </Btn>
        )}
      </View>
    </View>
  );
}
