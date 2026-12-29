/** The lines a note is about, as code reads in the chat. */
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block';
import { FadeLabel } from '@/components/ui/fade-label';
import { isLargeCode, languageOfPath } from '@/lib/highlighter';
import { useHighlightedCode } from '@/lib/use-highlighted-code';
import type { DraftCodeNote } from './draft-content-store';

export const lineRange = ({ startLine, endLine }: DraftCodeNote) =>
  startLine === endLine ? `${startLine}` : `${startLine}–${endLine}`;

export function CodeLines({ item }: { item: DraftCodeNote }) {
  const { filePath, startLine, lineContent } = item;
  const language = languageOfPath(filePath);
  const lines = useHighlightedCode(lineContent, isLargeCode(lineContent) ? '' : language);
  const name = filePath.split(/[\\/]/).pop() ?? filePath;
  const folder = filePath.slice(0, -name.length - 1);
  return (
    <CodeBlock size="sm" aria-label="Selected lines">
      <CodeBlockHeader>
        <CodeBlockTitle className="max-w-full">
          <FadeLabel>{`${name}:${lineRange(item)}`}</FadeLabel>
        </CodeBlockTitle>
        {folder && <FadeLabel className="shrink-[99]">{folder}</FadeLabel>}
        {language && <span className="shrink-0">{language}</span>}
      </CodeBlockHeader>
      <CodeBlockContent className="max-h-[calc(8lh+0.375rem)]" lineNumbers startLine={startLine}>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}
