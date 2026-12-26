import type { CSSProperties } from 'react';
import { MessageSquarePlus, Quote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppendQuoteSegment } from '@/features/chat/composer/segments/use-append-quote-segment';
import { outputSource } from '@/features/chat/thread/quote-source';
import { useOpenNewThreadDraft } from '@/features/sessions/new-thread/use-open-new-thread-draft';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { getCachedTerminal } from './terminal-cache-lifecycle';

interface Props {
  terminalId: string;
  source: string;
}

export default function Selection({ terminalId, source, text, style }: Props & { text: string; style: CSSProperties }) {
  const append = useAppendQuoteSegment();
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
