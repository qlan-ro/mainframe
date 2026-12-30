import { Pressable, View } from 'react-native';
import { ChevronRight, CloudOff } from 'lucide-react-native';
import { openWorkerPage, useLostWorker } from '../../hooks/useLostWorker';
import { Spin } from '../ui/spin';
import { Text } from '../ui/text';
import { TRAY_ICON, TRAY_ROW_HEIGHT, useTrayTheme } from './activity/ComposerTray';

const box = 'mx-3 mt-1.5 flex-row items-center gap-2 rounded-xl border-hairline border-mv-border bg-mv-chip-bg px-3.5';

/** Above the message box while the worker doesn't answer. The chat stays to read and the box to write in. */
export function ConnectionLine() {
  const t = useTrayTheme();
  const lost = useLostWorker();
  if (!lost || lost.loss === 'short') return null;
  if (lost.loss === 'reconnecting')
    return (
      <View testID="chat-connection" className={box} style={{ minHeight: TRAY_ROW_HEIGHT }}>
        <Spin size={13} color={t.text3} />
        <Text accessibilityLiveRegion="polite" className="text-mv-15 font-semibold text-mv-text-2">
          Reconnecting…
        </Text>
      </View>
    );
  return (
    <Pressable
      testID="chat-connection"
      accessibilityRole="button"
      accessibilityLiveRegion="polite"
      accessibilityHint="Shows what else you can do"
      onPress={openWorkerPage}
      className={box}
      style={{ minHeight: TRAY_ROW_HEIGHT }}
    >
      <CloudOff size={TRAY_ICON} color={t.amber} />
      <Text numberOfLines={1} className="min-w-0 flex-1 text-mv-15 font-semibold text-mv-amber">
        {`Can’t reach ${lost.label}`}
      </Text>
      <ChevronRight size={TRAY_ICON} color={t.text3} />
    </Pressable>
  );
}
