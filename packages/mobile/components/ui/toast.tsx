import { useEffect } from 'react';
import { AccessibilityInfo, AppState, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUniwind } from 'uniwind';
import { Text } from './text';
import { useToastStore } from '../../store/toast';
import { MV_SHADOWS } from '../../theme/tokens';
import { useKeyboardHeight } from '../../hooks/useKeyboardUp';

const VISIBLE_MS = 1600;
const UNDO_MS = 6000;
/** "Copied" is read at a glance. A sentence stays long enough to be read. */
const visibleFor = (message: string) => Math.max(VISIBLE_MS, Math.min(message.length * 70, 6000));

/** Runs `end` after `ms` in front of the person. Leaving the app stops the time, and coming back starts it over. */
function whileInFront(ms: number, end: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const follow = (state: string | null | undefined) => {
    clearTimeout(timer);
    if (state !== 'background' && state !== 'inactive') timer = setTimeout(end, ms);
  };
  const subscription = AppState.addEventListener('change', follow);
  follow(AppState.currentState);
  return () => {
    clearTimeout(timer);
    subscription.remove();
  };
}

/** Mounted once in the root layout; `showToast()` from anywhere raises it. */
export function ToastHost() {
  const message = useToastStore((s) => s.message);
  const undo = useToastStore((s) => s.undo);
  const nonce = useToastStore((s) => s.nonce);
  const expired = useToastStore((s) => s.expired);
  const hide = useToastStore((s) => s.hide);
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const { theme: colorScheme } = useUniwind();
  const shadow = MV_SHADOWS[colorScheme === 'dark' ? 'dark' : 'light'];

  useEffect(() => {
    if (!message) return;
    AccessibilityInfo.announceForAccessibility(undo ? message + '. Undo available' : message);
    return whileInFront(undo ? UNDO_MS : visibleFor(message), () => {
      hide();
      expired?.();
    });
  }, [message, nonce, undo, expired, hide]);

  if (!message) return null;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: (keyboard || insets.bottom) + 96,
        alignItems: 'center',
      }}
    >
      <View
        testID="toast"
        style={{
          borderWidth: shadow.ringWidth,
          borderColor: shadow.ringColor,
          // A pill this small sits far closer to the surface than MV_SHADOWS' popover drop.
          shadowColor: shadow.shadowColor,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: colorScheme === 'dark' ? 0.4 : 0.14,
          shadowRadius: 12,
          elevation: 8,
        }}
        className="mx-6 flex-row items-center rounded-[20px] bg-mv-pop-bg px-4 py-2"
      >
        <Text className="shrink text-center text-mv-15 font-medium text-mv-text">{message}</Text>
        {undo && (
          <Pressable
            accessibilityRole="button"
            className="min-h-11 justify-center pl-4"
            onPress={() => {
              hide();
              undo();
            }}
          >
            <Text className="text-mv-accent-ink">Undo</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
