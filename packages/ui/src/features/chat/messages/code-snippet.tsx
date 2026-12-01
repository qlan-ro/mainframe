/** `L42–46` / `L42` — shared snippet helpers for review-comment cards. */
import { useState, type ComponentProps } from 'react';
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '@/components/ui/code-block';
import { ShowMore } from '../tools/bodies/Surface';

export function SnippetLines({
  lines,
  start,
  ...props
}: { lines: readonly string[]; start: number } & ComponentProps<typeof CodeBlockContent>) {
  return (
    <CodeBlockContent {...props} lineNumbers startLine={start}>
      {lines.map((line, index) => (
        <CodeBlockLine key={index}>{line}</CodeBlockLine>
      ))}
    </CodeBlockContent>
  );
}

/** `L42–46` / `L42` — shared with ReviewCommentCard. */
export function rangeLabel(range: { start: number; end?: number }): string {
  return range.end != null && range.end !== range.start ? `L${range.start}–${range.end}` : `L${range.start}`;
}

const COLLAPSED_LINES = 7;

export function SnippetBlock({ id, lines, start }: { id: string; lines: readonly string[]; start: number }) {
  const [expanded, setExpanded] = useState(false);
  const needsClamp = lines.length > COLLAPSED_LINES;
  const shown = expanded ? lines : lines.slice(0, COLLAPSED_LINES);

  return (
    <CodeBlock size="sm">
      <CodeBlockContent
        data-testid={`chat-user-snippet-scroll-${id}`}
        className={expanded ? 'max-h-[240px]' : undefined}
      >
        {shown.map((line, index) => (
          <CodeBlockLine key={index} lineNumber={start + index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
      {needsClamp && (
        <ShowMore
          testId={`chat-user-snippet-expand-${id}`}
          label={expanded ? 'Collapse' : `Show all ${lines.length} lines`}
          expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        />
      )}
    </CodeBlock>
  );
}
