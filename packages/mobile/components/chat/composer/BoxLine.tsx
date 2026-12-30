import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { X, type LucideIcon } from 'lucide-react-native';
import { useTrayTheme } from '../activity/ComposerTray';

/** Text in the message box starts under the chat's text; words beside an icon start under the drawer's. */
export const BOX_INSET = 27;

interface Props {
  icon: LucideIcon;
  children: ReactNode;
  testID?: string;
  closeLabel: string;
  closeTestID: string;
  onClose?: () => void;
}

/** A line on top of the message box that says what the message is about, and can be closed. */
export function BoxLine({ icon: Icon, children, testID, closeLabel, closeTestID, onClose }: Props) {
  const t = useTrayTheme();
  return (
    <View testID={testID} className="min-h-10 flex-row items-center gap-2" style={{ paddingLeft: BOX_INSET }}>
      <Icon size={16} color={t.text3} />
      {children}
      <Pressable
        testID={closeTestID}
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        hitSlop={{ top: 2, bottom: 2, left: 4, right: 8 }}
        onPress={onClose}
        className="-ml-3 h-10 w-8 items-center justify-center"
        style={{ marginRight: BOX_INSET - 11 }}
      >
        <X size={16} color={t.text3} />
      </Pressable>
    </View>
  );
}
