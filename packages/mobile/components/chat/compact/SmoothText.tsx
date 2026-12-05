import type { TextStyle } from 'react-native';
import { Text, MV_MAX_FONT_SCALE_CONTENT } from '../../ui/text';
import { useSmoothText } from '../../../hooks/useSmoothText';

interface SmoothTextProps {
  text: string;
  /** The text is still streaming in. */
  running: boolean;
  style?: TextStyle;
  testID?: string;
}

/** Plain text that reveals itself while it streams (reasoning); nothing else about it differs from `Text`. */
export function SmoothText({ text, running, style, testID }: SmoothTextProps) {
  const shown = useSmoothText(text, running);
  return (
    <Text testID={testID} maxFontSizeMultiplier={MV_MAX_FONT_SCALE_CONTENT} style={style}>
      {shown}
    </Text>
  );
}
