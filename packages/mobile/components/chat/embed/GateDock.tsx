import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardUp } from '../../../hooks/useKeyboardUp';
import { Text } from '../../ui/text';
import { BoxBelow } from '../activity/ComposerTray';

export function GateDock({
  pending,
  focused,
  stop,
  notes,
  drawer,
  children,
}: {
  focused: boolean;
  pending: boolean;
  /** Missing until the session can be stopped. */
  stop?: () => void;
  notes: ReactNode;
  /** Stays while the message box is put away. */
  drawer: ReactNode;
  children: ReactNode;
}) {
  const [writing, setWriting] = useState(false);
  const keyboard = useKeyboardUp();
  const { bottom } = useSafeAreaInsets();
  if (focused && pending && !writing) setWriting(true);
  if (!pending && writing) setWriting(false);
  const hidden = pending && !writing;
  return (
    <>
      <View style={{ display: hidden ? 'none' : 'flex' }}>{notes}</View>
      <BoxBelow.Provider value={!hidden}>{drawer}</BoxBelow.Provider>
      <View style={{ display: hidden ? 'none' : 'flex' }}>{children}</View>
      {hidden && !keyboard && (
        <View className="flex-row items-center justify-between px-4" style={{ paddingBottom: bottom }}>
          <Pressable accessibilityRole="button" className="min-h-11 justify-center" onPress={() => setWriting(true)}>
            <Text className="text-mv-14 text-mv-accent-ink">Write a message</Text>
          </Pressable>
          {stop && (
            <Pressable
              accessibilityRole="button"
              className="min-h-11 flex-row items-center justify-center gap-2"
              onPress={stop}
            >
              <Text className="text-mv-14 text-mv-red">Stop</Text>
              <View className="size-3 rounded-[2px] bg-mv-red" />
            </Pressable>
          )}
        </View>
      )}
    </>
  );
}
