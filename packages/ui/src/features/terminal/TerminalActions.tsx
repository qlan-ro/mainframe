import { lazy, Suspense, useState, useEffect, useRef, type CSSProperties } from 'react';
import { ArrowDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { selectionPlace } from './selection-place';
import { getCachedTerminal } from './terminal-cache-lifecycle';

const Selection = lazy(() => import('./TerminalSelection'));

interface Props {
  terminalId: string;
  source: string;
}

export function TerminalActions({ terminalId, source }: Props) {
  const [text, setText] = useState('');
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const top = useRef<HTMLSpanElement>(null);
  const [above, setAbove] = useState(false);
  useEffect(() => {
    const term = getCachedTerminal(terminalId)?.term;
    if (!term) return;
    const put = () => setPlace(selectionPlace(term, top.current?.parentElement ?? null));
    const scroll = () => {
      setAbove(term.buffer.active.viewportY < term.buffer.active.baseY);
      put();
    };
    const select = () => {
      setText(term.getSelection());
      put();
    };
    const selection = term.onSelectionChange(select);
    const position = term.onScroll(scroll);
    const size = term.onResize(put);
    scroll();
    select();
    return () => {
      selection.dispose();
      position.dispose();
      size.dispose();
    };
  }, [terminalId]);
  return (
    <>
      <span ref={top} hidden />
      {place && text.trim() && (
        <Suspense fallback={null}>
          <Selection text={text} style={place} source={source} terminalId={terminalId} />
        </Suspense>
      )}
      {above && (
        <Button
          data-testid="terminal-bottom"
          aria-label="Scroll to bottom"
          size="icon"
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
