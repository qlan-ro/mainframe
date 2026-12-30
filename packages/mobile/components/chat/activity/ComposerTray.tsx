import { createContext, useContext, useState, type ReactNode } from 'react';
import { Pressable, View, ScrollView, useWindowDimensions } from 'react-native';
import { useUniwind } from 'uniwind';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { FadingName } from '../../ui/fading-name';
import { MV_DARK, MV_LIGHT, type MVTheme } from '../../../theme/tokens';

export const TRAY_ROW_HEIGHT = 44;
export const TRAY_ICON = 16;
/** Under the chat's own text: icons start 36 px from the edge of the screen, and words beside one at 60. */
export const TRAY_INSET = 16;
export const TRAY_TEXT_INSET = TRAY_INSET + TRAY_ICON + 8;
export const TRAY_END = 12;

/** How far the drawer reaches in behind the message box, and the gap the box keeps above itself. */
const TUCK = 17;
export const BOX_GAP = 6;
const FADE = 28;

const InDrawer = createContext(false);
/** False while the message box is put away: nothing is there to slide behind. */
export const BoxBelow = createContext(false);

export function useTrayTheme(): MVTheme {
  const { theme } = useUniwind();
  return theme === 'dark' ? MV_DARK : MV_LIGHT;
}

/** The outline and white of the message box, 12 px narrower on each side. */
const frame = (t: MVTheme) =>
  ({
    marginHorizontal: 20,
    marginTop: BOX_GAP,
    borderWidth: 1,
    borderRadius: 12,
    borderColor: t.borderH,
    backgroundColor: t.card,
    overflow: 'hidden',
  }) as const;

/** One section of the drawer, or a card of its own where there is no drawer. */
export function TrayCard({ testID, children }: { testID: string; children: ReactNode }) {
  const t = useTrayTheme();
  return (
    <View testID={testID} style={useContext(InDrawer) ? undefined : frame(t)}>
      {children}
    </View>
  );
}

/** Everything that waits or runs beside the chat, in one drawer that slides out from behind the message box. */
export function Drawer({ children }: { children: ReactNode }) {
  const t = useTrayTheme();
  const { height } = useWindowDimensions();
  const tucked = useContext(BoxBelow);
  const [rows, setRows] = useState(0);
  const [room, setRoom] = useState(0);
  const [offset, setOffset] = useState(0);
  return (
    <InDrawer.Provider value>
      <View
        testID="chat-activity"
        style={{
          ...frame(t),
          flexShrink: 1,
          ...(tucked && {
            marginBottom: -(TUCK + BOX_GAP),
            paddingBottom: TUCK,
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
          }),
        }}
      >
        <ScrollView
          contentContainerStyle={{ gap: 8 }}
          testID="chat-activity-list"
          style={{ maxHeight: height * 0.45, flexShrink: 1 }}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={32}
          onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.height)}
          onContentSizeChange={(_, content) => setRows(content)}
          onScroll={({ nativeEvent }) => setOffset(nativeEvent.contentOffset.y)}
        >
          {children}
        </ScrollView>
        {rows - room - offset > 1 && (
          <View
            pointerEvents="none"
            className="absolute inset-x-0"
            style={{
              height: FADE,
              bottom: tucked ? TUCK : 0,
              experimental_backgroundImage: `linear-gradient(to bottom, ${t.card}00, ${t.card})`,
            }}
          />
        )}
      </View>
    </InDrawer.Provider>
  );
}

interface TrayHeaderProps {
  icon: ReactNode;
  label: string;
  /** A second control between the label and the arrow. */
  action?: ReactNode;
  labelTestID?: string;
  labelColor?: string;
  expanded: boolean;
  onToggle: () => void;
  toggleTestID: string;
  accessibilityLabel: string;
}

/** A one-line summary that folds and unfolds the rows below it. */
export function TrayHeader(props: TrayHeaderProps) {
  const { icon, label, action, labelTestID, labelColor, expanded, onToggle, toggleTestID, accessibilityLabel } = props;
  const t = useTrayTheme();
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <View className="flex-row items-center">
      <Pressable
        testID={toggleTestID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ expanded }}
        accessibilityValue={{ text: label }}
        onPress={onToggle}
        className="min-w-0 flex-1 flex-row items-center gap-2"
        style={{ minHeight: TRAY_ROW_HEIGHT, paddingLeft: TRAY_INSET }}
      >
        {icon}
        <FadingName
          fill
          surface="card"
          testID={labelTestID}
          style={{ color: labelColor ?? t.text2, fontSize: 15, fontWeight: '600' }}
        >
          {label}
        </FadingName>
      </Pressable>
      {action}
      <Pressable
        accessible={false}
        onPress={onToggle}
        className="justify-center pl-2"
        style={{ minHeight: TRAY_ROW_HEIGHT, paddingRight: TRAY_END }}
      >
        <Chevron size={16} color={t.text3} />
      </Pressable>
    </View>
  );
}
