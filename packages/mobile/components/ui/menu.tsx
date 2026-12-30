import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Modal, Pressable, View, useWindowDimensions } from 'react-native';
import type { ViewInstance } from 'react-native';
import { Text } from './text';
import type { LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { usePathname } from 'expo-router';
import { useUniwind } from 'uniwind';
import { HEX_BLACK, MV_SHADOWS, hexAlpha } from '../../theme/tokens';

export interface MenuRow {
  label: string;
  /** What is set now, before the icon. */
  value?: string;
  icon?: ReactNode;
  danger?: boolean;
  sep?: boolean;
  onPress?: () => void;
}

interface MenuProps {
  /** What the menu is about, above its rows. */
  card?: ReactNode;
  visible: boolean;
  onClose: () => void;
  rows: MenuRow[];
  width?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Window-space Y of the row that opened the menu; the panel is right-aligned and clamped near it. */
  anchorPageY?: number;
  /** Render as a plain absolute overlay instead of a native Modal, so it stacks inside another
   *  overlay (e.g. a bottom sheet) instead of covering the whole native window. */
  overlay?: boolean;
}

/** Keeps the panel clear of the status bar and the home indicator when it is anchored near an edge. */
const MENU_EDGE_MARGIN = 60;

export function Menu(props: MenuProps) {
  const { card, visible, onClose, rows, width = 250, style, testID = 'menu', anchorPageY, overlay } = props;
  const { theme: colorScheme } = useUniwind();
  const shadow = MV_SHADOWS[colorScheme === 'dark' ? 'dark' : 'light'];
  const { height: windowHeight } = useWindowDimensions();

  // Dismiss on navigation: the native Modal outlives a route change (deep link,
  // push-notification tap), leaving the menu floating over the new screen.
  const pathname = usePathname();
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current !== pathname) {
      lastPath.current = pathname;
      if (visible) onClose();
    }
  }, [pathname, visible, onClose]);

  // The overlay variant is nested (e.g. inside a sheet), so its own origin has to be
  // subtracted before a window-space anchor means anything.
  const rootRef = useRef<ViewInstance>(null);
  const [rootY, setRootY] = useState(0);
  const [panelHeight, setPanelHeight] = useState(0);
  const measureRoot = useCallback(() => {
    rootRef.current?.measureInWindow((_x, y) => setRootY(y));
  }, []);
  const onPanelLayout = useCallback((e: LayoutChangeEvent) => setPanelHeight(e.nativeEvent.layout.height), []);

  const anchored = anchorPageY !== undefined;
  const maxTop = Math.max(MENU_EDGE_MARGIN, windowHeight - panelHeight - MENU_EDGE_MARGIN) - rootY;
  const top = Math.min(Math.max(anchorPageY ?? 0, MENU_EDGE_MARGIN) - rootY, maxTop);

  const panel = (
    // A pressable is one element to a screen reader, which would hide the rows inside it.
    <Pressable
      accessible={false}
      onLayout={onPanelLayout}
      onPress={(e) => e.stopPropagation()}
      style={[
        {
          width,
          shadowColor: shadow.shadowColor,
          shadowOffset: shadow.shadowOffset,
          shadowOpacity: shadow.shadowOpacity,
          shadowRadius: shadow.shadowRadius,
          elevation: 12,
        },
        style,
      ]}
      className="rounded-r13"
    >
      <View
        testID={testID}
        style={{ borderWidth: shadow.ringWidth, borderColor: shadow.ringColor }}
        className="overflow-hidden rounded-r13 bg-mv-pop-bg"
      >
        {rows.map((row, i) => {
          if (row.sep) {
            return <View key={`sep-${i}`} testID={`${testID}-sep-${i}`} className="h-1.5 bg-mv-raised" />;
          }
          const prevSep = i > 0 && rows[i - 1].sep;
          return (
            <Pressable
              key={row.label}
              testID={`${testID}-row-${row.label}`}
              accessibilityRole="menuitem"
              accessibilityLabel={[row.label, row.value].filter(Boolean).join(', ')}
              onPress={() => {
                onClose();
                row.onPress?.();
              }}
              className={`min-h-11 flex-row items-center justify-between px-4 py-[11px] ${
                i > 0 && !prevSep ? 'border-t-hairline border-mv-hairline' : ''
              }`}
            >
              <Text className={`text-mv-17 ${row.danger ? 'text-mv-red' : 'text-mv-text'}`}>{row.label}</Text>
              {row.value ? (
                <Text numberOfLines={1} className="ml-3 mr-2 flex-1 text-right text-mv-15 text-mv-text-3">
                  {row.value}
                </Text>
              ) : null}
              {row.icon}
            </Pressable>
          );
        })}
      </View>
    </Pressable>
  );

  const content = (
    <Pressable
      testID={`${testID}-backdrop`}
      accessible={false}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
      onPress={onClose}
      className="absolute inset-0"
    >
      <View className="absolute inset-0" style={{ backgroundColor: hexAlpha(HEX_BLACK, 0.14) }} />
      <BlurView intensity={card ? 24 : 6} tint="dark" style={{ position: 'absolute', inset: 0 }} />
      {anchored ? (
        <View style={{ position: 'absolute', top, left: 24, right: 24, alignItems: 'flex-end' }}>{panel}</View>
      ) : card ? (
        <View className="flex-1 justify-center gap-2.5 px-4">
          {card}
          <View className="items-end">{panel}</View>
        </View>
      ) : (
        <View className="flex-1 items-center justify-center">{panel}</View>
      )}
    </Pressable>
  );

  if (overlay) {
    if (!visible) return null;
    return (
      <View
        ref={rootRef}
        onLayout={measureRoot}
        testID={`${testID}-overlay`}
        pointerEvents="box-none"
        className="absolute inset-0"
      >
        {content}
      </View>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} testID={`${testID}-modal`}>
      {content}
    </Modal>
  );
}
