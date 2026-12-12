/** A file's lines, numbered from where they start in the file and highlighted by its language. */
import { FileInput } from 'lucide-react';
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
import { useOpenFile } from '../chat-tool-context';
import { CodeAction, FileTitle, ShowMoreFooter, useShowMore, useWrap, WrapToggle } from './code-frame';
import type { CodeLine } from './code-lines';

/** Opens the file in the editor at the block's first line. */
export function OpenInEditor({ path, line, testId }: { path: string; line?: number; testId: string }) {
  const { openFile, revealFile } = useOpenFile();
  return (
    <CodeAction
      desktopOnly
      label="Open in editor"
      testId={testId}
      onClick={() => {
        openFile(path, line != null && line >= 1 ? { source: true, line: line - 1, character: 0 } : { source: true });
        revealFile(path);
      }}
    >
      <FileInput />
    </CodeAction>
  );
}

export function CodeBody({
  id,
  path,
  lines,
  testId,
  openable = true,
}: {
  id: string;
  path: string;
  lines: readonly CodeLine[];
  testId: string;
  /** Whether `path` names a file the editor can open; a skill's body is titled SKILL.md but is no file here. */
  openable?: boolean;
}) {
  const more = useShowMore(id, lines.length, 12);
  const { wrap, toggle } = useWrap(id);
  const shown = lines.slice(0, more.shown);
  const text = shown.map((line) => line.text).join('\n');
  const language = languageOfPath(path);
  const highlighted = useHighlightedCode(text, isLargeCode(text) ? '' : language);
  const start = lines[0]?.number ?? 1;
  return (
    <CodeBlock size="sm" data-testid={testId}>
      <CodeBlockHeader>
        <FileTitle path={path} />
        {language && <span data-testid={`${testId}-language`}>{language}</span>}
        <CodeBlockActions>
          <WrapToggle wrap={wrap} onToggle={toggle} testId={`${testId}-wrap`} />
          {path && openable && <OpenInEditor path={path} line={lines[0]?.number} testId={`${testId}-open`} />}
          <CodeBlockCopyButton value={lines.map((line) => line.text).join('\n')} data-testid={`${testId}-copy`} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent {...more.content} wrap={wrap} lineNumbers startLine={start}>
        {shown.map((line, index) => (
          // What a read printed after the file has no number of its own.
          <CodeBlockLine key={index} number={line.number === undefined ? null : undefined}>
            {highlighted[index]}
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
      <ShowMoreFooter more={more} total={lines.length} testId={`${testId}-more`} />
    </CodeBlock>
  );
}
