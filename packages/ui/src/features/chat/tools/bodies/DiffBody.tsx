/**
 * An edit's changed lines: ink on the tint, colour only in the +/− column
 * (T1b). One line number, the side the line belongs to.
 */
import { Fragment } from 'react';
import type { DiffHunk } from '@qlan-ro/mainframe-types';
import { TokenLine, useShikiTokens } from '@/lib/shiki-tokens';
import { cn } from '@/lib/utils';
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '@/components/ui/code-block';
import { ShowMore, useClampedLines } from './Surface';

interface DiffLine {
  readonly kind: 'add' | 'del' | 'ctx';
  readonly number: number;
  readonly text: string;
  /** First line of a later hunk: lines between were left out. */
  readonly gap: boolean;
}

function diffLines(hunks: readonly DiffHunk[]): DiffLine[] {
  return hunks.flatMap((hunk, hunkIndex) => {
    let before = hunk.oldStart;
    let after = hunk.newStart;
    return hunk.lines
      .filter((line) => !line.startsWith('\\'))
      .map((line, index) => {
        const kind = line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : 'ctx';
        const number = kind === 'del' ? before : after;
        if (kind !== 'add') before++;
        if (kind !== 'del') after++;
        return { kind, number, text: line.slice(1), gap: index === 0 && hunkIndex > 0 } as const;
      });
  });
}

const DIFF_VARIANT = { add: 'added', del: 'removed', ctx: 'default' } as const;

function Row({ line, tokens }: { line: DiffLine; tokens?: NonNullable<ReturnType<typeof useShikiTokens>>[number] }) {
  const spoken = line.kind === 'ctx' ? '' : line.kind === 'add' ? 'Added: ' : 'Removed: ';
  return (
    <CodeBlockLine
      data-diff={line.kind}
      variant={DIFF_VARIANT[line.kind]}
      lineNumber={line.number}
      className={cn('after:content-none', line.kind === 'add' && 'mf-tr-add', line.kind === 'del' && 'mf-tr-del')}
    >
      {spoken && <span className="sr-only">{spoken}</span>}
      {spoken && (
        <span
          aria-hidden
          className={cn('absolute start-1 top-0 select-none', line.kind === 'add' ? 'text-mf-tr-ok' : 'text-mf-tr-del')}
        >
          {line.kind === 'add' ? '+' : '−'}
        </span>
      )}
      <span className="whitespace-pre">
        {line.text ? (
          line.kind === 'ctx' && tokens ? (
            <TokenLine tokens={tokens} addNewline={false} />
          ) : (
            line.text
          )
        ) : (
          '\n'
        )}
      </span>
    </CodeBlockLine>
  );
}

export function DiffBody({
  id,
  hunks,
  path,
  testId,
}: {
  id: string;
  hunks: readonly DiffHunk[];
  path?: string;
  testId: string;
}) {
  const lines = diffLines(hunks);
  const { shown, hidden, showAll } = useClampedLines(id, lines, 16);
  const tokens = useShikiTokens(shown.map((line) => line.text).join('\n'), path?.split('.').pop(), 'transcript');
  return (
    <CodeBlock size="sm" data-testid={testId}>
      {/* Tight top and bottom, so the coloured rows nearly meet the frame. */}
      <CodeBlockContent className="group-data-[size=sm]/code-block:py-1">
        {shown.map((line, index) => (
          <Fragment key={index}>
            {line.gap && (
              <CodeBlockLine aria-hidden className="text-muted-foreground select-none">
                ⋯
              </CodeBlockLine>
            )}
            <Row line={line} tokens={tokens?.[index]} />
          </Fragment>
        ))}
      </CodeBlockContent>
      {hidden > 0 && <ShowMore testId={`${testId}-more`} label={`Show ${hidden} more lines`} onClick={showAll} />}
    </CodeBlock>
  );
}
