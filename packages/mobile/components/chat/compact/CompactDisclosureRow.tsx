import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { Text } from '../../ui/text';
import { anyOpen, useDisclosureStore } from '../../../store/disclosure';
import { useToolTheme } from '../tools/shared';

interface Props {
  /** Identity of every call the row shows: any one open opens the row, and toggling sets them all. */
  memberKeys: readonly string[];
  label: string;
  icon: ReactNode;
  trailing?: ReactNode;
  /** A row with nothing to open is a plain line. */
  expandable?: boolean;
  /** Called as the row is toggled, with the state it is going to. */
  onToggle?: (open: boolean) => void;
  children?: ReactNode;
}

/** One single-line step: status icon, label, a trailing readout, and its details underneath when open. */
export function CompactDisclosureRow({
  memberKeys,
  label,
  icon,
  trailing,
  expandable = true,
  onToggle,
  children,
}: Props) {
  const t = useToolTheme();
  const open = useDisclosureStore((state) => anyOpen(state.values, memberKeys));
  const id = encodeURIComponent(memberKeys[0] ?? '');
  const Chevron = open ? ChevronDown : ChevronRight;
  const line = (
    <View className="flex-row items-center gap-2 py-1.5" style={{ minHeight: 32 }}>
      {icon}
      <Text numberOfLines={1} className="flex-1 text-mv-13 text-mv-text-3" style={{ minWidth: 0 }}>
        {label}
      </Text>
      {trailing}
      {expandable ? <Chevron size={12} color={t.text4} /> : null}
    </View>
  );
  if (!expandable) {
    return (
      <View testID={`mf-compact-row-${id}`} accessible accessibilityLabel={label}>
        {line}
      </View>
    );
  }
  return (
    <View testID={`mf-compact-row-${id}`}>
      <Pressable
        testID={`mf-compact-toggle-${id}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        hitSlop={{ top: 6, bottom: 6 }}
        onPress={() => {
          useDisclosureStore.getState().setValues(memberKeys, !open);
          onToggle?.(!open);
        }}
      >
        {line}
      </Pressable>
      {open ? (
        <View
          testID={`mf-compact-details-${id}`}
          className="gap-2 py-1 pl-3"
          style={{ marginLeft: 7, borderLeftWidth: 0.5, borderLeftColor: t.border }}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
}
