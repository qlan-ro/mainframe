import { useEffect, useLayoutEffect, useRef } from 'react';
import { TerminalActions } from './TerminalActions';
import { getCachedTerminal, getOrCreate } from './terminal-cache';
import { claimTerminalFocus, onTerminalFocusRequest } from './terminal-focus';

interface Props {
  terminalId: string;
  visible: boolean;
  source?: string;
}

const RESIZE_DEBOUNCE_MS = 150;

export function TerminalInstance({ terminalId, visible, source }: Props): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<{ fit: () => void } | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const entry = getOrCreate(terminalId);
    fitRef.current = entry.fitAddon;
    container.appendChild(entry.wrapper);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver((entries) => {
      const e = entries[0];
      if (!e) return;
      const { width, height } = e.contentRect;
      if (width === 0 || height === 0) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          entry.fitAddon.fit();
        } catch {
          /* container transitioning — ResizeObserver retries on next resize */
        }
      }, RESIZE_DEBOUNCE_MS);
    });
    observer.observe(container);

    return () => {
      clearTimeout(timer);
      observer.disconnect();
      // Detach but DO NOT dispose — output is preserved across switches.
      if (entry.wrapper.parentNode === container) {
        container.removeChild(entry.wrapper);
      }
      fitRef.current = null;
    };
  }, [terminalId]);

  useEffect(() => {
    if (!visible || !fitRef.current) return;
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        try {
          fitRef.current?.fit();
        } catch {
          /* layout not ready — ResizeObserver retries */
        }
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, [visible]);

  // Claim a deliberate open (⌘J, add menu, tab click). Runs once for the current
  // visibility, then stays subscribed so a request arriving while this terminal
  // is already the active tab focuses it too.
  useEffect(() => {
    const apply = (): void => {
      if (!visible) return;
      if (claimTerminalFocus(terminalId)) getCachedTerminal(terminalId)?.term.focus();
    };
    apply();
    return onTerminalFocusRequest(apply);
  }, [terminalId, visible]);

  return (
    <div
      ref={containerRef}
      data-testid={`run-terminal-${terminalId}`}
      className="absolute inset-0 bg-background px-[14px] py-[10px]"
      style={{ visibility: visible ? (source ? 'inherit' : 'visible') : 'hidden' }}
    >
      <TerminalActions terminalId={terminalId} source={source ?? 'Terminal'} visible={visible} />
    </div>
  );
}
