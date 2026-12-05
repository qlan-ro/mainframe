import { Platform, Text, type StyleProp, type TextStyle } from 'react-native';
import type { MvSelectableTextProps, SelectableRun } from './MvSelectableText';

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** A figure space is as wide as a digit; it stands in for paragraph indents, which a plain
 *  `Text` cannot express. */
const INDENT_SPACE = ' ';

/** The fallback is one `Text`, so tab stops and hanging indents degrade to spaces. */
function displayText(run: SelectableRun, atParagraphStart: boolean, fontSize: number): string {
  let text = run.text.replace(/\t/g, run.marker ? ' ' : '  ');
  if (run.upper) text = text.toUpperCase();
  if (!atParagraphStart || !run.firstIndent) return text;
  return INDENT_SPACE.repeat(Math.round(run.firstIndent / (fontSize * 0.55))) + text;
}

/** Plain selectable `Text` rendering of the runs, used where the native view is unavailable (Expo Go). */
export function FallbackSelectableText({
  runs,
  color,
  linkColor,
  codeColor,
  codeBackground,
  markerColor,
  fontSize = 15.5,
  lineHeight = 23.5,
  fontFamily,
  style,
  onLinkPress,
  testID,
}: MvSelectableTextProps) {
  let atParagraphStart = true;
  const parts = runs.map((run, i) => {
    const text = displayText(run, atParagraphStart, fontSize);
    atParagraphStart = run.text.endsWith('\n');
    return (
      <Text
        key={i}
        onPress={run.link ? () => onLinkPress?.(run.link!) : undefined}
        style={{
          fontWeight: run.bold ? '600' : undefined,
          fontStyle: run.italic ? 'italic' : undefined,
          fontFamily: run.code ? MONO : undefined,
          color: run.link ? linkColor : run.marker ? markerColor : run.code ? (codeColor ?? color) : run.color,
          backgroundColor: run.code ? codeBackground : undefined,
        }}
      >
        {text}
      </Text>
    );
  });

  return (
    <Text
      selectable
      testID={testID}
      style={[{ color, fontSize, lineHeight, fontFamily }, style as StyleProp<TextStyle>]}
    >
      {parts}
    </Text>
  );
}
