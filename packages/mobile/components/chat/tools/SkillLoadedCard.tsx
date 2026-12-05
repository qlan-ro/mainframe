import { Text } from '../../ui/text';
import { useColorScheme } from 'nativewind';
import { Zap } from 'lucide-react-native';
import { MV_LIGHT, MV_DARK } from '../../../theme/tokens';
import { Pill } from './Pill';
import { MarkdownText } from '../MarkdownText';

interface Props {
  skillName: string;
  path: string;
  content: string;
  /** The system message holding the card, so its open state survives scrolling away. */
  retainId?: string;
}

export function SkillLoadedCard({ skillName, content, retainId }: Props) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pill retainId={retainId} body={<MarkdownText text={content} />}>
      <Zap size={12} color={t.text3} />
      <Text style={{ color: t.text2, fontSize: 12.5, fontWeight: '500', flexShrink: 1 }}>
        Using skill: <Text style={{ color: t.accent }}>{skillName}</Text>
      </Text>
    </Pill>
  );
}
