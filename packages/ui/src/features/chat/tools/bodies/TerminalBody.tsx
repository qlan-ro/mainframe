/**
 * A command and what it printed, on the terminal's ground (T1b). As the Code Block docs put
 * output in a Trace, it wraps and scrolls inside a capped block. It streams through
 * `useHighlightedCode`'s `terminal` language: while a command runs, only the lines that
 * arrived since the last chunk are coloured, and the lines before keep their nodes.
 */
import { TerminalIcon } from 'lucide-react';
import { stripEscapes } from '@/lib/terminal-lines';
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
import { useWrap, WrapToggle } from './code-frame';

export function TerminalBody({ id, command, output }: { id: string; command?: string; output: string }) {
  const text = stripEscapes(output).replace(/\n$/, '');
  const lines = useHighlightedCode(text, 'terminal');
  const { wrap, toggle } = useWrap(`terminal:${id}`, true);
  return (
    <CodeBlock size="sm" variant="terminal" data-testid="chat-bash-region">
      <CodeBlockHeader>
        <CodeBlockTitle>
          <TerminalIcon />
          Terminal
        </CodeBlockTitle>
        <CodeBlockActions>
          <WrapToggle wrap={wrap} onToggle={toggle} testId="chat-bash-wrap" />
          <CodeBlockCopyButton value={text} disabled={!text} data-testid="chat-bash-copy" />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent
        role="region"
        aria-label="Command output"
        data-testid="chat-bash-output"
        wrap={wrap}
        className="max-h-64"
      >
        {command && (
          <CodeBlockLine>
            <span className="text-muted-foreground select-none">$ </span>
            {command}
          </CodeBlockLine>
        )}
        {text && lines.map((line, index) => <CodeBlockLine key={index}>{line}</CodeBlockLine>)}
      </CodeBlockContent>
    </CodeBlock>
  );
}
