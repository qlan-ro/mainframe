import { useMemo, useRef, useState, type ReactNode } from 'react';
import { GitCompare, MessageSquare } from 'lucide-react';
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
import { CodeAction, FileTitle, ShowMoreFooter, usePreviewToggle, useWrap, WrapToggle } from './code-frame';
import { OpenInEditor } from './CodeBody';
import { isTouchTranscript } from '../../transcript-density';
import { diffLines, previewLines, type DiffLine } from './diff-preview';
import { markWords, wordRanges } from './diff-words';
import { DiffComment, moveLine, type LineCommentProps } from './DiffComment';
import { useDiffComments } from './kept-diff-comments';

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
    while (end < lines.length && lines[end]!.hunk === lines[start]!.hunk && (end === start || !lines[end]!.gap)) end++;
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

export const patchText = (lines: readonly DiffLine[]) => lines.map((line) => MARK[line.kind] + line.text).join('\n');

/** A line with no code: it holds a newline, as Code Block's own empty lines do, so a copied selection keeps it. */
function blank(node: ReactNode): boolean {
  return node === '' || node == null || (Array.isArray(node) && node.length === 0);
}

/** How each line is drawn: its highlighted code, and the words that changed in it. */
export function useDiffCode(shown: DiffLine[], path?: string) {
  const large = useMemo(() => isLargeCode(shown.map((line) => line.text).join('\n')), [shown]);
  const highlighter = useHighlighter(large ? '' : languageOfPath(path));
  const highlighted = useMemo(() => highlightDiff(shown, highlighter), [shown, highlighter]);
  const marks = useMemo(() => (large ? undefined : wordRanges(shown)), [large, shown]);
  return { highlighted, marks };
}

function usePreview(id: string, hunks: readonly DiffHunk[], path?: string) {
  const lines = useMemo(() => diffLines(hunks), [hunks]);
  const preview = useMemo(() => previewLines(lines), [lines]);
  const hidden = lines.length - preview.length;
  const more = usePreviewToggle(id, hidden > 0, 20);
  const shown = more.expanded ? lines : preview;
  const code = useDiffCode(shown, path);
  const patch = useMemo(() => patchText(lines), [lines]);
  return { shown, ...code, hidden, more, patch, first: lines[0]?.number };
}

type Preview = ReturnType<typeof usePreview>;

interface DiffRowProps {
  line: DiffLine;
  code: ReactNode;
  ranges?: Parameters<typeof markWords>[1];
  /** Lets the line be commented on. */
  comment?: Omit<LineCommentProps, 'line'> & { lineKey: string; tabbable: boolean; onFocus: () => void };
}

export function DiffRow({ line, code, ranges, comment }: DiffRowProps) {
  const button = useRef<HTMLButtonElement>(null);
  const noted = comment && (comment.open || comment.text.trim() !== '');
  const label = { add: 'added ', del: 'removed ', ctx: '' }[line.kind];
  return (
    <>
      {line.gap > 0 && (
        <CodeBlockLine number={null} className="text-muted-foreground select-none">
          {line.gap} {line.gap === 1 ? 'line' : 'lines'} not changed
        </CodeBlockLine>
      )}
      <CodeBlockLine
        data-diff={line.kind}
        variant={VARIANT[line.kind]}
        number={noted ? null : line.number}
        className={ranges && (line.kind === 'add' ? 'bg-success/5!' : 'bg-(--red)/5!')}
      >
        {comment && (
          <button
            ref={button}
            type="button"
            data-comment-line={comment.lineKey}
            aria-label={`Comment on ${label}line ${line.number}`}
            className="absolute inset-y-0 left-1 w-9 cursor-pointer rounded-sm hover:bg-primary/10 focus-visible:focus-line-inset"
            tabIndex={comment.tabbable ? 0 : -1}
            onFocus={comment.onFocus}
            onKeyDown={moveLine}
            onClick={comment.onOpen}
          >
            {noted && (
              <span
                data-testid="chat-diff-comment-badge"
                className="absolute top-1/2 right-0 grid size-4.5 -translate-y-1/2 place-items-center rounded-sm bg-primary text-primary-foreground"
              >
                <MessageSquare className="size-3" />
              </span>
            )}
          </button>
        )}
        {SPOKEN[line.kind] && <span className="sr-only">{SPOKEN[line.kind]}</span>}
        {blank(code) ? '\n' : ranges ? markWords(code, ranges, line.kind === 'add') : code}
      </CodeBlockLine>
      {noted && (
        <DiffComment
          {...comment}
          line={line}
          onClose={() => {
            comment.onClose();
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}

function DiffRows({ id, view, path }: { id: string; view: Preview; path?: string }) {
  const [editing, setEditing] = useState<string>();
  const [focused, setFocused] = useState(0);
  const { texts, write } = useDiffComments(id);
  return view.shown.map((line, index) => {
    const key = `${line.kind}-${line.number}-${line.hunk}`;
    const comment = path
      ? {
          path,
          id: `${id}-${key}`,
          lineKey: key,
          text: texts[key] ?? '',
          open: editing === key,
          tabbable: index === Math.min(focused, view.shown.length - 1),
          onFocus: () => setFocused(index),
          onOpen: () => setEditing(key),
          onText: (text: string) => write(key, text),
          onClose: () => setEditing((open) => (open === key ? undefined : open)),
        }
      : undefined;
    return (
      <DiffRow key={key} line={line} code={view.highlighted[index]} ranges={view.marks?.get(index)} comment={comment} />
    );
  });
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
  const view = usePreview(id, hunks, path);
  const { wrap, toggle } = useWrap(id);
  const touch = isTouchTranscript();
  const actions = (
    <CodeBlockActions className="[[data-slot=code-block]>&]:group-hover/output-row:opacity-100 [[data-slot=code-block]>&]:group-focus-within/output-row:opacity-100">
      <WrapToggle wrap={wrap} onToggle={toggle} testId={`${testId}-wrap`} />
      {touch && onOpenDiff && (
        <CodeAction desktopOnly label="Open in the diff editor" testId={`${testId}-open-diff`} onClick={onOpenDiff}>
          <GitCompare />
        </CodeAction>
      )}
      {touch && path && <OpenInEditor path={path} line={view.first} testId={`${testId}-open`} />}
      <CodeBlockCopyButton value={view.patch} data-testid={`${testId}-copy`} />
    </CodeBlockActions>
  );
  return (
    <CodeBlock size="sm" data-testid={testId} className="@container">
      {touch ? (
        <CodeBlockHeader>
          {path && <FileTitle path={path} />}
          {path && languageOfPath(path) && <span data-testid={`${testId}-language`}>{languageOfPath(path)}</span>}
          {actions}
        </CodeBlockHeader>
      ) : (
        actions
      )}
      <CodeBlockContent {...view.more.content} wrap={wrap} lineNumbers>
        <DiffRows id={id} view={view} path={touch ? undefined : path} />
      </CodeBlockContent>
      <ShowMoreFooter more={view.more} remaining={view.hidden} total={view.shown.length} testId={`${testId}-more`} />
    </CodeBlock>
  );
}
