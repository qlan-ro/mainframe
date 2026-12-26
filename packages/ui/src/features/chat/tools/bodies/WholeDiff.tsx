import { useMemo } from 'react';
import type { DiffHunk } from '@qlan-ro/mainframe-types';
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block';
import { DiffRow, useDiffCode } from './DiffBody';
import { diffLines } from './diff-preview';

/**
 * The transcript's diff with nothing folded, clipped or off to the side, for a change that must be read
 * before it is allowed. Its lines keep their stored order, as `visibleText` expects.
 */
export function WholeDiff({ hunks, path, testId }: { hunks: readonly DiffHunk[]; path?: string; testId: string }) {
  const lines = useMemo(() => diffLines(hunks), [hunks]);
  const { highlighted, marks } = useDiffCode(lines, path);
  return (
    <CodeBlock size="sm" data-testid={testId}>
      <CodeBlockContent
        wrap
        lineNumbers
        tabIndex={-1}
        className="overflow-visible [&_[data-slot=code-block-line-content]]:wrap-anywhere [&_[data-slot=code-block-line-content]]:stored-order"
      >
        {lines.map((line, index) => (
          <DiffRow
            key={`${line.kind}-${line.number}-${line.hunk}`}
            line={line}
            code={highlighted[index]}
            ranges={marks?.get(index)}
          />
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}
