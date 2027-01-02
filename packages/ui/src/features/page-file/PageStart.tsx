import { Square } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface Props {
  identity: string;
  testId: string;
  onPaused?: () => void;
  refresh?: () => void;
  children: (answered: () => void) => ReactNode;
}

function marker(identity: string) {
  let hash = 2166136261;
  for (const char of identity) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  return 'preview-start:' + hash.toString(36);
}

function remember(key: string, value: string | null, owner?: string) {
  try {
    if (owner && localStorage.getItem(key) !== owner) return;
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // When storage is unavailable every mount requires a click.
  }
}

function stored(key: string) {
  try {
    return !!localStorage.getItem(key);
  } catch {
    return false;
  }
}

function mayStart(key: string, owner: string) {
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, owner);
    return true;
  } catch {
    return false;
  }
}

function useStartup(key: string, owner: string) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  const clear = useCallback(() => {
    cancel();
    remember(key, null, owner);
  }, [key, owner, cancel]);
  const answered = useCallback(() => {
    // The first height can arrive before a load handler blocks the event loop.
    timer.current ??= setTimeout(() => remember(key, null, owner), 1000);
  }, [key, owner]);
  return { answered, clear, cancel };
}

export function PageStart({ identity, testId, refresh, onPaused, children }: Props) {
  const key = marker(identity);
  const [owner] = useState(() => crypto.randomUUID());
  const [running, setRunning] = useState<boolean>();
  const { answered, clear, cancel } = useStartup(key, owner);
  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      setRunning(mayStart(key, owner));
      return clear;
    },
    [key, owner, clear],
  );
  function stop() {
    cancel();
    remember(key, 'paused');
    setRunning(false);
  }
  function run() {
    if (refresh && stored(key)) {
      remember(key, null);
      refresh();
    } else {
      remember(key, owner);
      setRunning(true);
    }
  }
  return (
    <div ref={attach} className="contents">
      {running !== undefined && (
        <Playback onPaused={onPaused} running={running} run={run} stop={stop} testId={testId}>
          {running && children(answered)}
        </Playback>
      )}
    </div>
  );
}

interface PlaybackProps {
  onPaused?: () => void;
  running: boolean;
  testId: string;
  run: () => void;
  stop: () => void;
  children: ReactNode;
}

function Playback({ running, run, stop, testId, children, onPaused }: PlaybackProps) {
  useEffect(() => {
    if (!running) onPaused?.();
  }, [running, onPaused]);
  if (!running)
    return (
      <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-background p-3 text-center text-sm text-muted-foreground">
        This page is paused. Running it could freeze the app.
        <Button size="sm" variant="outline" data-testid={testId + '-run'} onClick={run}>
          Run
        </Button>
      </div>
    );
  return (
    <>
      {children}
      <Button
        size="icon-xs"
        variant="secondary"
        aria-label="Stop page"
        title="Stop page"
        className="absolute top-2 right-10 z-10"
        data-testid={testId + '-stop'}
        onClick={stop}
      >
        <Square />
      </Button>
    </>
  );
}
