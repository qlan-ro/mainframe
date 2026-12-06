/**
 * An edit's changed lines on Code Block's `added` and `removed` lines, highlighted by the
 * file's language. Each hunk's old side (context and removed lines) and new side (context
 * and added lines) are highlighted on their own, from a fresh grammar state, so a removed
 * `/*` cannot turn the replacement into a comment and nothing carries across the lines a
 * hunk break leaves out. Each row takes the tokens of the side it belongs to. One line
 * number, that side's; a break between hunks is an unnumbered `⋯`.
 */
import { Fragment, useMemo, type ReactNode } from 'react';
import { GitCompare } from 'lucide-react';
import type { DiffHunk } from '@qlan-ro/mainframe-types';
import { isLargeCode, languageOfPath } from '@/lib/highlighter';
import { useHighlighter } from '@/lib/use-highlighted-code';
import type { LoadedHighlighter } from '@/lib/highlighter';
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
  /** Which hunk the line is in. */
  readonly hunk: number;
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
        return { kind, number, text: line.slice(1), gap: index === 0 && hunkIndex > 0, hunk: hunkIndex } as const;
      });
  });
}

/**
 * Each line's highlighted code: per hunk, the old side and the new side each tokenized
 * from a fresh state, then each line given its own side's tokens (a context line is on
 * both and takes the new side's). Without a highlighter, the plain text.
 */
export function highlightDiff(lines: readonly DiffLine[], highlighter: LoadedHighlighter | null): ReactNode[] {
  if (!highlighter) return lines.map((line) => line.text);
  const out: ReactNode[] = [];
  for (let start = 0; start < lines.length;) {
    let end = start;
    while (end < lines.length && lines[end]!.hunk === lines[start]!.hunk) end++;
    const hunk = lines.slice(start, end);
    const side = (skip: DiffLine['kind']) => {
      const rows = hunk.filter((line) => line.kind !== skip);
      return highlighter.highlight(rows.map((line) => line.text).join('\n')).lines;
    };
    const before = side('add');
    const after = side('del');
    let b = 0;
    let a = 0;
    for (const line of hunk) {
      if (line.kind === 'del') out.push(before[b++]);
      else {
        out.push(after[a++]);
        if (line.kind === 'ctx') b++;
      }
    }
    start = end;
  }
  return out;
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
  const lines = useMemo(() => diffLines(hunks), [hunks]);
  const more = useShowMore(id, lines.length, 16);
  const { wrap, toggle } = useWrap(id);
  const shown = useMemo(() => lines.slice(0, more.shown), [lines, more.shown]);
  const large = useMemo(() => isLargeCode(shown.map((line) => line.text).join('\n')), [shown]);
  const highlighter = useHighlighter(large ? '' : languageOfPath(path));
  const highlighted = useMemo(() => highlightDiff(shown, highlighter), [shown, highlighter]);
  const patch = lines.map((line) => MARK[line.kind] + line.text).join('\n');
  return (
    <CodeBlock size="sm" data-testid={testId}>
      <CodeBlockHeader>
        {path && <FileTitle path={path} />}
        {path && languageOfPath(path) && <span data-testid={`${testId}-language`}>{languageOfPath(path)}</span>}
        <CodeBlockActions>
          <WrapToggle wrap={wrap} onToggle={toggle} testId={`${testId}-wrap`} />
          {onOpenDiff && (
            <CodeAction desktopOnly label="Open in the diff editor" testId={`${testId}-open-diff`} onClick={onOpenDiff}>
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
