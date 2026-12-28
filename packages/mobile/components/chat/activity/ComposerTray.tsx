import { createContext, useContext, type ReactNode } from 'react';
import { Pressable, View, ScrollView } from 'react-native';
import { useUniwind } from 'uniwind';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { Text } from '../../ui/text';
import { MV_DARK, MV_LIGHT, type MVTheme } from '../../../theme/tokens';

export const HiddenResults = createContext<{
  hidden: ReadonlySet<string>;
  setHidden: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
} | null>(null);
export const ActivityOpen = createContext<boolean | undefined>(undefined);
export const TRAY_ROW_HEIGHT = 44;

export function useTrayTheme(): MVTheme {
  const { theme } = useUniwind();
  return theme === 'dark' ? MV_DARK : MV_LIGHT;
}

/**
 * The card that holds composer-adjacent activity: ongoing tasks, held messages. A `shrinking`
 * card gives up height above the keyboard; it needs a scrolling child that shrinks with it.
 */
export function TrayCard({
  testID,
  shrinking,
  children,
}: {
  testID: string;
  shrinking?: boolean;
  children: ReactNode;
}) {
  const t = useTrayTheme();
  if (useContext(ActivityOpen)) return <>{children}</>;
  return (
    <View
      testID={testID}
      style={{
        marginHorizontal: 12,
        marginTop: 6,
        flexShrink: shrinking ? 1 : 0,
        borderRadius: 13,
        overflow: 'hidden',
        backgroundColor: t.raised,
        borderWidth: 0.5,
        borderColor: t.border,
      }}
    >
      {children}
    </View>
  );
}

interface TrayHeaderProps {
  icon: ReactNode;
  label: string;
  /** The part of the label that needs the person, which leads it in amber. */
  urgent?: string;
  /** A second control between the label and the arrow. */
  action?: ReactNode;
  labelTestID?: string;
  labelColor?: string;
  expanded: boolean;
  onToggle: () => void;
  toggleTestID: string;
  accessibilityLabel: string;
}

/** A one-line summary that folds and unfolds the tray's rows. */
export function TrayHeader({
  icon,
  label,
  urgent,
  action,
  labelTestID,
  labelColor,
  expanded,
  onToggle,
  toggleTestID,
  accessibilityLabel,
}: TrayHeaderProps) {
  const t = useTrayTheme();
  if (useContext(ActivityOpen) !== undefined) return null;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const arrow = <Chevron size={15} color={t.text3} />;
  const summary = (
    <Pressable
      testID={toggleTestID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ expanded }}
      accessibilityValue={{ text: [urgent, label].filter(Boolean).join(' · ') }}
      onPress={onToggle}
      className={action ? 'min-w-0 flex-1 flex-row items-center' : 'flex-row items-center'}
      style={{ gap: 7, minHeight: TRAY_ROW_HEIGHT, paddingHorizontal: 12 }}
    >
      {icon}
      <Text
        testID={labelTestID}
        numberOfLines={1}
        style={{ flex: 1, color: labelColor ?? t.text2, fontSize: 13, fontWeight: '600' }}
      >
        {urgent && <Text style={{ color: t.amber, fontSize: 13, fontWeight: '600' }}>{urgent}</Text>}
        {urgent && label ? ` · ${label}` : label}
      </Text>
      {!action && arrow}
    </Pressable>
  );
  if (!action) return summary;
  return (
    <View className="flex-row items-center">
      {summary}
      {action}
      <Pressable
        accessible={false}
        onPress={onToggle}
        className="justify-center pr-3"
        style={{ minHeight: TRAY_ROW_HEIGHT }}
      >
        {arrow}
      </Pressable>
    </View>
  );
}

export function TrayDivider() {
  return <View className="h-hairline bg-mv-hairline" style={{ marginLeft: 12 }} />;
}

export function TrayList({ children, testID }: { children: ReactNode; testID?: string }) {
  if (useContext(ActivityOpen)) return <>{children}</>;
  return (
    <ScrollView
      testID={testID}
      style={{ maxHeight: TRAY_ROW_HEIGHT * 4, flexShrink: 1 }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}
