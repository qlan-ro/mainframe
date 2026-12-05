import { View } from 'react-native';
import { Check, CircleHelp, CircleX, Clock, Octagon } from 'lucide-react-native';
import { Spin } from '../../ui/spin';
import { useToolTheme } from '../tools/shared';
import type { ToolStatus } from '../../../lib/compact/types';

const SIZE = 13;

/** A step's state as an icon; the row's label and accessibility label carry the same state in words. */
export function CompactStatusIcon({
  status,
  testID,
}: {
  status: ToolStatus | 'active' | 'completed';
  testID?: string;
}) {
  const t = useToolTheme();
  let icon;
  switch (status) {
    case 'running':
    case 'active':
      icon = <Spin size={SIZE - 1} color={t.text3} testID="mf-compact-spin" />;
      break;
    case 'failed':
      icon = <CircleX size={SIZE} color={t.red} />;
      break;
    case 'stopped':
    case 'declined':
      icon = <Octagon size={SIZE} color={t.text3} />;
      break;
    case 'awaiting-approval':
      icon = <Clock size={SIZE} color={t.amber} />;
      break;
    case 'unknown':
      icon = <CircleHelp size={SIZE} color={t.text3} />;
      break;
    default:
      icon = <Check size={SIZE} color={t.text3} />;
  }
  return (
    <View testID={testID} style={{ width: 16, alignItems: 'center' }} importantForAccessibility="no-hide-descendants">
      {icon}
    </View>
  );
}
