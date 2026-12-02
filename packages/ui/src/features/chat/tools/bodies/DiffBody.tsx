/**
 * An edit's changed lines on Code Block's `added` and `removed` lines, highlighted by the
 * file's language as the docs' streaming diff is: the markers come off, the code is
 * highlighted as one, and each line takes its variant. One line number, the side the line
 * belongs to; a break between hunks is an unnumbered `⋯`.
 */
import { Fragment, type ReactNode } from 'react';
import { GitCompare } from 'lucide-react';
import type { DiffHunk } from '@qlan-ro/mainframe-types';
import { isLargeCode, languageOfPath } from '@/lib/highlighter';
import { useHighlightedCode } from '@/lib/use-highlighted-code';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
} from '@/components/ui/code-block';
import { CodeAction, FileTitle, ShowMoreFooter, useShowMore, useWrap, WrapToggle } from './code-frame';
import { OpenInEditor } from './CodeBody';

interface DiffLine {
  readonly kind: 'add' | 'del' | 'ctx';
  readonly number: number;
  readonly text: string;
  /** First line of a later hunk: lines between were left out. */
  readonly gap: boolean;
}

export function diffLines(hunks: readonly DiffHunk[]): DiffLine[] {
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

const VARIANT = { add: 'added', del: 'removed', ctx: 'default' } as const;
const SPOKEN = { add: 'Added: ', del: 'Removed: ', ctx: '' } as const;
const MARK = { add: '+', del: '-', ctx: ' ' } as const;

/** A line with no code: it holds a newline, as Code Block's own empty lines do, so a copied selection keeps it. */
function blank(node: ReactNode): boolean {
  return node === '' || node == null || (Array.isArray(node) && node.length === 0);
}

export function DiffBody({
  id,
  hunks,
  path,
  onOpenDiff,
  testId,
}: {
  id: string;
  hunks: readonly DiffHunk[];
  path?: string;
  /** Opens the change in the diff editor. */
  onOpenDiff?: () => void;
  testId: string;
}) {
  const lines = diffLines(hunks);
  const more = useShowMore(id, lines.length, 16);
  const { wrap, toggle } = useWrap(id);
  const shown = lines.slice(0, more.shown);
  const source = shown.map((line) => line.text).join('\n');
  const highlighted = useHighlightedCode(source, isLargeCode(source) ? '' : languageOfPath(path));
  const patch = lines.map((line) => MARK[line.kind] + line.text).join('\n');
  return (
    <CodeBlock size="sm" data-testid={testId}>
      <CodeBlockHeader>
        {path && <FileTitle path={path} />}
        {path && languageOfPath(path) && <span data-testid={`${testId}-language`}>{languageOfPath(path)}</span>}
        <CodeBlockActions>
          <WrapToggle wrap={wrap} onToggle={toggle} testId={`${testId}-wrap`} />
          {onOpenDiff && (
            <CodeAction label="Open in the diff editor" testId={`${testId}-open-diff`} onClick={onOpenDiff}>
              <GitCompare />
            </CodeAction>
          )}
          {path && <OpenInEditor path={path} line={lines[0]?.number} testId={`${testId}-open`} />}
          <CodeBlockCopyButton value={patch} data-testid={`${testId}-copy`} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent {...more.content} wrap={wrap} lineNumbers>
        {shown.map((line, index) => (
          <Fragment key={index}>
            {line.gap && (
              <CodeBlockLine aria-hidden number={null} className="text-muted-foreground select-none">
                ⋯
              </CodeBlockLine>
            )}
            <CodeBlockLine data-diff={line.kind} variant={VARIANT[line.kind]} number={line.number}>
              {SPOKEN[line.kind] && <span className="sr-only">{SPOKEN[line.kind]}</span>}
              {blank(highlighted[index]) ? '\n' : highlighted[index]}
            </CodeBlockLine>
          </Fragment>
        ))}
      </CodeBlockContent>
      <ShowMoreFooter more={more} total={lines.length} testId={`${testId}-more`} />
    </CodeBlock>
  );
}
