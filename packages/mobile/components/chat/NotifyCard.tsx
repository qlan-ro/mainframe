import { useState } from 'react';
import { View } from 'react-native';
import { usePushPermission } from '../../hooks/usePushPermission';
import { useSettingsStore } from '../../store/settings';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';

/** Asks about notifications where they first help: in a chat whose agent works. It stays until it is answered. */
export function NotifyCard({ working }: { working: boolean }) {
  const { permission, ask } = usePushPermission();
  const later = useSettingsStore((s) => s.notifyLater);
  const setLater = useSettingsStore((s) => s.setNotifyLater);
  const [shown, setShown] = useState(false);
  if (working && !shown) setShown(true);
  if (!shown || later || permission !== 'undetermined') return null;
  return (
    <View
      testID="chat-notify"
      className="mx-3 mt-1.5 gap-3 rounded-xl border-hairline border-mv-border bg-mv-chip-bg p-3"
    >
      <Text className="px-0.5 text-mv-16 leading-[21px] text-mv-text">
        Should this phone tell you when the agent is done or needs you?
      </Text>
      <View className="flex-row gap-2">
        <Btn small kind="outline" testID="chat-notify-later" onPress={setLater}>
          Not now
        </Btn>
        <Btn small flex kind="primary" testID="chat-notify-on" onPress={() => void ask()}>
          Turn on notifications
        </Btn>
      </View>
    </View>
  );
}
