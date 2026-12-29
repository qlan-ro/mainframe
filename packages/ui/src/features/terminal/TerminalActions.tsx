import { lazy, Suspense, useState, useEffect, useRef, type CSSProperties } from 'react';
import { ArrowDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Picked } from '@/features/chat/composer/draft-content/PickedNote';
import { onOutputNote } from './output-note';
import { selectionArea, selectionPlace } from './selection-place';
import { getCachedTerminal } from './terminal-cache-lifecycle';

const Selection = lazy(() => import('./TerminalSelection'));
const PickedNote = lazy(async () => ({
  default: (await import('@/features/chat/composer/draft-content/PickedNote')).PickedNote,
}));

interface Props {
  terminalId: string;
  source: string;
  visible: boolean;
}

const NOWHERE = { x: 0, y: 0, w: 0, h: 0 };

/** Follows the selected text while output moves it. */
function useSelected(terminalId: string) {
  const [text, setText] = useState('');
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const [area, setArea] = useState({ at: NOWHERE, away: false });
  const [above, setAbove] = useState(false);
  const top = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const term = getCachedTerminal(terminalId)?.term;
    if (!term) return;
    const put = () => {
      const pane = top.current?.parentElement ?? null;
      setPlace(selectionPlace(term, pane));
      const at = selectionArea(term, pane);
      setArea((last) => (at ? { at, away: false } : { ...last, away: true }));
    };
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
  return { top, text, place, area, above };
}

export function TerminalActions({ terminalId, source, visible }: Props) {
  const { top, text, place, area, above } = useSelected(terminalId);
  const [picked, setPicked] = useState<Omit<Picked, 'at'> | null>(null);
  if (picked && !visible) setPicked(null);
  useEffect(() => onOutputNote(terminalId, setPicked), [terminalId]);
  function close() {
    setPicked(null);
    getCachedTerminal(terminalId)?.term.clearSelection();
  }
  return (
    <>
      <span ref={top} hidden />
      <Suspense fallback={null}>
        {picked && visible && <PickedNote picked={{ ...picked, ...area }} close={close} />}
        {!picked && place && text.trim() && (
          <Selection text={text} style={place} source={source} terminalId={terminalId} pick={setPicked} />
        )}
      </Suspense>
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
