import { Pressable, View } from 'react-native';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { Text } from '../../ui/text';
import { useDisclosureStore } from '../../../store/disclosure';
import { formatDurationMs } from '../../../lib/format-duration';
import { turnDuration } from '../../../lib/compact/turn-timing';
import type { TurnDisclosure } from '../../../lib/compact/turn-types';
import { useToolTheme } from '../tools/shared';
import { useCompactTranscript } from './CompactTranscriptContext';

/**
 * "Worked for 2m 05s": the header a provider turn's finished work folds behind, with the final answer left
 * outside it. While the turn runs it carries no clock (the chat's working row is the one live timer), and a
 * turn that was cut short or whose metadata is unreliable stays open and cannot be folded.
 */
export function CompactTurnDisclosure({ turn }: { turn: TurnDisclosure }) {
  const t = useToolTheme();
  const { isOpen, toggleTurn } = useCompactTranscript();
  const open = isOpen(turn.key);
  const invalid = useDisclosureStore((state) => !!state.invalid[turn.key]);
  const duration = turn.running ? undefined : turnDuration(turn.timing, false, Date.now());
  const label = duration === undefined ? 'Work details' : `Worked for ${formatDurationMs(duration)}`;
  const Chevron = open ? ChevronDown : ChevronRight;
  const locked = turn.unsafe || invalid;
  return (
    <View>
      <Pressable
        testID={`mf-compact-turn-toggle-${encodeURIComponent(turn.key)}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open, disabled: locked }}
        disabled={locked}
        hitSlop={{ top: 6, bottom: 6 }}
        onPress={() => toggleTurn(turn.key)}
        className="flex-row items-center gap-2 py-1.5"
        style={{ minHeight: 32 }}
      >
        <Chevron size={12} color={t.text4} />
        <Text className="text-mv-13 text-mv-text-3">{label}</Text>
      </Pressable>
    </View>
  );
}
