/**
 * A command and what it printed, on the terminal's ground (T1b). As the Code Block docs put
 * output in a Trace, it wraps and scrolls inside a capped block. It colours through
 * `useHighlightedCode`'s `terminal` language, so output that grows (a background command's,
 * re-read while it runs) colours only the lines that arrived since the last read, and the
 * lines before keep their nodes. A foreground command's output arrives once, when it ends:
 * neither adapter forwards it while the command runs.
 */
import { OutputLocations } from './OutputLocations';
import { memo, type ReactNode } from 'react';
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

/** A printed line; rows already on screen keep their highlighted node, so they skip rendering. */
const TerminalLine = memo(function TerminalLine({ line, text }: { line: ReactNode; text: string }) {
  return <CodeBlockLine>{text ? <OutputLocations text={text} fallback={line} /> : null}</CodeBlockLine>;
});

export function TerminalBody({ id, command, output }: { id: string; command?: string; output: string }) {
  const printed = stripEscapes(output);
  // The hook drops the closing newline itself; Copy takes the same text.
  const lines = useHighlightedCode(printed, 'terminal');
  const text = printed.replace(/\n$/, '');
  const raw = text.split('\n');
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
          <CodeBlockCopyButton
            value={text}
            disabledReason={text ? undefined : 'There is no output to copy'}
            data-testid="chat-bash-copy"
          />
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
        {text && lines.map((line, index) => <TerminalLine key={index} line={line} text={raw[index] ?? ''} />)}
      </CodeBlockContent>
    </CodeBlock>
  );
}
