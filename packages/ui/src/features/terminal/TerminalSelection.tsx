import type { CSSProperties } from 'react';
import { MessageSquarePlus, Quote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppendQuoteSegment } from '@/features/chat/composer/segments/use-append-quote-segment';
import { outputSource } from '@/features/chat/thread/quote-source';
import { getCachedTerminal } from './terminal-cache-lifecycle';
import { useSessionFromOutput } from './terminal-comment';

interface Props {
  terminalId: string;
  source: string;
}

export default function Selection({ terminalId, source, text, style }: Props & { text: string; style: CSSProperties }) {
  const append = useAppendQuoteSegment();
  const { start, off } = useSessionFromOutput(source);
  const clear = () => getCachedTerminal(terminalId)?.term.clearSelection();
  return (
    <div
      data-testid="terminal-selection"
      style={style}
      className="absolute z-10 flex -translate-x-1/2 rounded-md border bg-popover p-1 shadow-md"
      onMouseDown={(event) => event.preventDefault()}
    >
      <Button
        variant="ghost"
        size="xs"
        data-testid="terminal-quote"
        onClick={() => {
          append(text, outputSource(source));
          clear();
        }}
      >
        <Quote />
        Quote
      </Button>
      <Button
        variant="ghost"
        size="xs"
        data-testid="terminal-new-session"
        disabledReason={off}
        onClick={() => {
          start(text);
          clear();
        }}
      >
        <MessageSquarePlus />
        New session
      </Button>
    </div>
  );
}
