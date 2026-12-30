/** A diagram or folder tree made of characters, as the phone shows it: never wrapped, on the full width of the screen. */
import { useState } from 'react';
import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton } from '@/components/ui/code-block';
import { cn } from '@/lib/utils';

const PLAIN = new Set(['', 'text', 'txt', 'plaintext', 'plain', 'ascii', 'tree', 'diagram', 'unknown']);
const DRAWN = /[\u2500-\u257f\u2580-\u259f]/g;
const TYPED = /^[ |]*(?:\+[-=]{2,}|[|`\\]-{2} )/gm;

export function isDrawing(code: string, language = ''): boolean {
  if (!PLAIN.has(language.toLowerCase())) return false;
  return (code.match(DRAWN)?.length ?? 0) > 1 || (code.match(TYPED)?.length ?? 0) > 1;
}

export function TextDrawing({ drawing }: { drawing: string }) {
  const [tapped, setTapped] = useState(false);
  return (
    <CodeBlock size="sm" data-text-drawing data-testid="chat-text-drawing" className="my-3">
      <CodeBlockActions className={cn('transition-opacity', !tapped && 'opacity-0! focus-within:opacity-100!')}>
        <CodeBlockCopyButton
          value={drawing}
          data-testid="chat-code-copy"
          className={cn(!tapped && 'pointer-events-none')}
        />
      </CodeBlockActions>
      <CodeBlockContent data-plain onClick={() => setTapped(!tapped)}>
        {drawing}
      </CodeBlockContent>
    </CodeBlock>
  );
}
