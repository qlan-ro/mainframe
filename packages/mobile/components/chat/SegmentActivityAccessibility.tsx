import { useMemo } from 'react';
import { View } from 'react-native';
import { markdownParser } from '../../lib/markdown-parser';
import type { SegmentActivity } from '../../lib/acp/segment-activity';

interface MarkdownToken {
  type: string;
  content: string;
  children?: MarkdownToken[] | null;
}
function tokenText(tokens: MarkdownToken[]): string {
  return tokens
    .map((token) => {
      if (token.children) return tokenText(token.children);
      return ['text', 'code_inline', 'code_block', 'fence'].includes(token.type) ? token.content : ' ';
    })
    .join('');
}
function activityLabel(text: string): string {
  const plain = tokenText(markdownParser.parse(text, {})).replace(/\s+/g, ' ').trim();
  if (!plain) return 'Text activity';
  return `Text activity: ${plain.slice(0, 80)}${plain.length > 80 ? '…' : ''}`;
}
export function SegmentActivityAccessibility({
  segment,
  text,
  inset = true,
}: {
  segment: SegmentActivity;
  text: string;
  inset?: boolean;
}) {
  const label = useMemo(() => activityLabel(text), [text]);
  return (
    <View
      testID={`assistant-segment-activity-${encodeURIComponent(segment.key)}`}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      accessibilityState={{ busy: segment.streaming }}
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: 16,
        height: 16,
        left: inset ? 0 : -16,
        top: 0,
        backgroundColor: 'transparent',
      }}
    />
  );
}
