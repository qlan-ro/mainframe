import { Pressable, View } from 'react-native';
import { Text } from '../../ui/text';
import type { useTranscriptHost } from './TranscriptHost';

const failureMessages = {
  assets: 'The bundled transcript could not be prepared.',
  document: 'The transcript page could not load.',
  'startup-timeout': 'The transcript page took too long to start.',
  'connection-settings': 'Check your paired worker in Settings.',
  'archive-outdated': 'Rebuild the transcript archive with pnpm prepare:embed, then rebuild the app.',
  'init-rejected': 'The transcript page rejected the startup request.',
  'init-timeout': 'The transcript page took too long to answer the startup request.',
  'init-unavailable': 'The app could not send the startup request.',
  'open-chat': 'The transcript could not switch sessions.',
};

export type Failure = NonNullable<ReturnType<typeof useTranscriptHost>['failure']>;

export function TranscriptFailure({ failure, retry }: { failure: Failure; retry: () => void }) {
  return (
    <View className="flex-1 items-center justify-center gap-2 px-6">
      <Text accessibilityRole="alert" className="text-center text-mv-text">
        Transcript unavailable
      </Text>
      <Text className="text-center text-mv-text">{failureMessages[failure]}</Text>
      <Pressable accessibilityRole="button" onPress={retry} className="min-h-11 justify-center px-4">
        <Text className="font-semibold text-mv-text">Retry</Text>
      </Pressable>
    </View>
  );
}
