import { lazy, Suspense, useState, useEffect } from 'react';
import { ArrowDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getCachedTerminal } from './terminal-cache-lifecycle';

const Selection = lazy(() => import('./TerminalSelection'));

interface Props {
  terminalId: string;
  source: string;
}

export function TerminalActions({ terminalId, source }: Props) {
  const [text, setText] = useState('');
  const [above, setAbove] = useState(false);
  useEffect(() => {
    const term = getCachedTerminal(terminalId)?.term;
    if (!term) return;
    const scroll = () => setAbove(term.buffer.active.viewportY < term.buffer.active.baseY);
    const select = () => setText(term.getSelection());
    const selection = term.onSelectionChange(select);
    const position = term.onScroll(scroll);
    scroll();
    select();
    return () => {
      selection.dispose();
      position.dispose();
    };
  }, [terminalId]);
  return (
    <>
      {text.trim() && (
        <Suspense fallback={null}>
          <Selection text={text} source={source} terminalId={terminalId} />
        </Suspense>
      )}
      {above && (
        <Button
          data-testid="terminal-bottom"
          aria-label="Scroll to bottom"
          size="icon-sm"
          variant="outline"
          className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full shadow-sm"
          onClick={() => getCachedTerminal(terminalId)?.term.scrollToBottom()}
        >
          <ArrowDown />
        </Button>
      )}
    </>
  );
}
