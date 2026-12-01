import { TokenLine, useShikiTokens } from '@/lib/shiki-tokens';
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '@/components/ui/code-block';
import { ShowMore, useClampedLines } from './Surface';
import type { CodeLine } from './code-lines';

/** Numbered, highlighted lines of one file. */
export function CodeBody({
  id,
  path,
  lines,
  testId,
}: {
  id: string;
  path: string;
  lines: readonly CodeLine[];
  testId: string;
}) {
  const { shown, hidden, showAll } = useClampedLines(id, lines);
  const tokens = useShikiTokens(shown.map((line) => line.text).join('\n'), path.split('.').pop(), 'transcript');
  return (
    <CodeBlock size="sm" data-testid={testId}>
      <CodeBlockContent>
        {shown.map((line, index) => (
          <CodeBlockLine key={index} lineNumber={line.number ?? null}>
            {line.text && (tokens?.[index] ? <TokenLine tokens={tokens[index]!} addNewline={false} /> : line.text)}
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
      {hidden > 0 && <ShowMore testId={`${testId}-more`} label={`Show all ${lines.length} lines`} onClick={showAll} />}
    </CodeBlock>
  );
}
