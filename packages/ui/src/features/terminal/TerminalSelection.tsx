import type { CSSProperties } from 'react';
import { MessageSquarePlus, Quote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { pickTarget, type Picked } from '@/features/chat/composer/draft-content/PickedNote';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { outputSource } from '@/features/chat/thread/quote-source';
import { useOpenNewThreadDraft } from '@/features/sessions/new-thread/use-open-new-thread-draft';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { getCachedTerminal } from './terminal-cache-lifecycle';

interface Props {
  terminalId: string;
  source: string;
  text: string;
  style: CSSProperties;
  /** Asks for a note on the selected text. */
  pick: (picked: Omit<Picked, 'at'>) => void;
}

const linesIn = (text: string) => {
  const count = text.trimEnd().split('\n').length;
  return `${count} ${count === 1 ? 'line' : 'lines'} of output`;
};

export default function Selection({ terminalId, source, text, style, pick }: Props) {
  const thread = useActiveThreadId();
  const open = useOpenNewThreadDraft();
  const { projectId } = useActiveIdentity();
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
        onClick={() =>
          pick({
            item: { kind: 'quote', quote: text, source: outputSource(source), note: '' },
            place: linesIn(text),
            target: pickTarget(thread),
          })
        }
      >
        <Quote />
        Quote
      </Button>
      <Button
        variant="ghost"
        size="xs"
        data-testid="terminal-new-session"
        disabledReason={projectId ? undefined : 'Choose a project first'}
        onClick={() => {
          if (projectId) void open({ projectId, prefill: `${outputSource(source)}\n${text}` });
          clear();
        }}
      >
        <MessageSquarePlus />
        New session
      </Button>
    </div>
  );
}
