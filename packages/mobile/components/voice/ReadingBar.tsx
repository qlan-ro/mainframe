import { useEffect } from 'react';
import { View } from 'react-native';
import { stopReading, useReadAloud } from '../../lib/voice/read-aloud';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';

/** While this chat's reply is read aloud. */
export function ReadingBar({ chatId }: { chatId: string }) {
  const reading = useReadAloud((s) => s.chatId) === chatId;
  useEffect(
    () => () => {
      if (useReadAloud.getState().chatId === chatId) stopReading();
    },
    [chatId],
  );
  if (!reading) return null;
  return (
    <View testID="reading-bar" className="flex-row items-center gap-2 px-4 py-1.5">
      <Text accessibilityLiveRegion="polite" className="flex-1 text-mv-14 text-mv-text-2">
        Reading the reply aloud
      </Text>
      <Btn small testID="reading-stop" onPress={stopReading}>
        Stop
      </Btn>
    </View>
  );
}
