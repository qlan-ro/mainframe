import type { CSSProperties } from 'react';
import { MessageSquarePlus, Quote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Picked } from '@/features/chat/composer/draft-content/PickedNote';
import { getCachedTerminal } from './terminal-cache-lifecycle';
import { useOutputPick, useSessionFromOutput } from './terminal-comment';

interface Props {
  terminalId: string;
  source: string;
  text: string;
  style: CSSProperties;
  /** Asks for a note on the selected text. */
  pick: (picked: Omit<Picked, 'at'>) => void;
}

export default function Selection({ terminalId, source, text, style, pick }: Props) {
  const pickOf = useOutputPick(source);
  const { start, off } = useSessionFromOutput(source);
  const clear = () => getCachedTerminal(terminalId)?.term.clearSelection();
  return (
    <div
      data-testid="terminal-selection"
      style={style}
      className="absolute z-10 flex -translate-x-1/2 rounded-md border bg-popover p-1 shadow-md"
      onMouseDown={(event) => event.preventDefault()}
    >
      <Button variant="ghost" size="xs" data-testid="terminal-quote" onClick={() => pick(pickOf(text))}>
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
