import type { ReactNode, Ref } from 'react';
import { View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../theme/tokens';

interface FindBlockSlotProps {
  /** The block shows the item holding the active find hit. */
  highlighted: boolean;
  /** Reports the slot's layout; passed only to the block a scroll-to-hit request is looking for. */
  onLayout?: () => void;
  ref?: Ref<View>;
  children: ReactNode;
}

/**
 * Wraps one block of a turn. It renders the same `View` whether or not it is
 * the hit, so a block that becomes the hit keeps its mounted state (an
 * expanded card stays expanded).
 */
export function FindBlockSlot({ highlighted, onLayout, ref, children }: FindBlockSlotProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View
      ref={ref}
      testID={highlighted ? 'mf-find-highlight' : undefined}
      onLayout={onLayout}
      // A layout-only view may be flattened away natively, and then cannot be measured.
      collapsable={onLayout ? false : undefined}
      style={highlighted ? { backgroundColor: hexAlpha(t.accent, 0.12), paddingVertical: 4 } : undefined}
    >
      {children}
    </View>
  );
}
