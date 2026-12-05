import { Text } from '../../ui/text';
import { useColorScheme } from 'nativewind';
import { Layers } from 'lucide-react-native';
import { MV_LIGHT, MV_DARK } from '../../../theme/tokens';
import { Pill } from './Pill';

export function CompactionPill() {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pill>
      <Layers size={12} color={t.text3} />
      <Text style={{ color: t.text2, fontSize: 12.5, fontWeight: '500' }}>Context compacted</Text>
    </Pill>
  );
}
