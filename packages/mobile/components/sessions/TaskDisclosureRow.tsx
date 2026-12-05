import { Pressable } from 'react-native';
import { Text } from '../ui/text';
import { useColorScheme } from 'nativewind';
import { ChevronDown, ChevronRight, ListChecks } from 'lucide-react-native';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Divider } from '../ui/group';
import { taskDisclosureLabel } from '../../lib/delegation';

interface TaskDisclosureRowProps {
  parentId: string;
  count: number;
  running: number;
  expanded: boolean;
  /** Indent matching the parent row's content. */
  depth: number;
  onToggle: () => void;
}

/** Collapsed-by-default disclosure beneath a chat that delegated tasks. */
export function TaskDisclosureRow({ parentId, count, running, expanded, depth, onToggle }: TaskDisclosureRowProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const indent = 66 + depth * 22;
  return (
    <>
      <Divider inset={indent} />
      <Pressable
        testID={`session-tasks-toggle-${parentId}`}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        className="flex-row items-center bg-mv-content"
        style={{ paddingVertical: 8, paddingRight: 14, paddingLeft: indent, gap: 6 }}
      >
        <ListChecks size={13} color={t.text3} />
        <Text style={{ flex: 1, fontSize: 13, color: t.text3 }} numberOfLines={1}>
          {taskDisclosureLabel(count, running)}
        </Text>
        <Chevron size={14} color={t.text4} />
      </Pressable>
    </>
  );
}
