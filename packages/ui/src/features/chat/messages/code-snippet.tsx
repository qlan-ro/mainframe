/** A review comment's lines of a file: Code Block numbered from the file's own line. */
import type { ComponentProps } from 'react';
import { languageOfPath } from '@/lib/highlighter';
import { useHighlightedCode } from '@/lib/use-highlighted-code';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block';
import { OpenInEditor } from '../tools/bodies/CodeBody';
import { ShowMoreFooter, useShowMore } from '../tools/bodies/code-frame';

/** The lines, numbered from `start` and highlighted by the file's language. */
export function SnippetLines({
  lines,
  start,
  path,
  ...props
}: { lines: readonly string[]; start: number; path?: string } & ComponentProps<typeof CodeBlockContent>) {
  const highlighted = useHighlightedCode(lines.join('\n'), languageOfPath(path));
  return (
    <CodeBlockContent {...props} lineNumbers startLine={start}>
      {lines.map((_, index) => (
        <CodeBlockLine key={index}>{highlighted[index]}</CodeBlockLine>
      ))}
    </CodeBlockContent>
  );
}

/** `L42–46` / `L42` — shared with ReviewCommentCard. */
export function rangeLabel(range: { start: number; end?: number }): string {
  return range.end != null && range.end !== range.start ? `L${range.start}–${range.end}` : `L${range.start}`;
}

/** Seven lines, then Show all; the range is the title, with Open in editor and Copy. */
export function SnippetBlock({
  id,
  lines,
  start,
  end,
  path,
}: {
  id: string;
  lines: readonly string[];
  start: number;
  end?: number;
  path?: string;
}) {
  const more = useShowMore(`snippet:${id}`, lines.length, 7, 0);
  return (
    <CodeBlock size="sm" data-testid={`chat-user-snippet-${id}`}>
      <CodeBlockHeader>
        <CodeBlockTitle>{rangeLabel({ start, end })}</CodeBlockTitle>
        <CodeBlockActions>
          {path && <OpenInEditor path={path} line={start} testId={`chat-user-snippet-open-${id}`} />}
          <CodeBlockCopyButton value={lines.join('\n')} data-testid={`chat-user-snippet-copy-${id}`} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <SnippetLines
        {...more.content}
        data-testid={`chat-user-snippet-scroll-${id}`}
        lines={lines.slice(0, more.shown)}
        start={start}
        path={path}
      />
      <ShowMoreFooter more={more} total={lines.length} testId={`chat-user-snippet-expand-${id}`} />
    </CodeBlock>
  );
}
