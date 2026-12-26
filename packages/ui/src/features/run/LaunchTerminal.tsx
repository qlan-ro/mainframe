import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { Terminal } from '@xterm/xterm';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { TerminalInstance } from '@/features/terminal/TerminalInstance';
import { PROCESS_EXITED, disposeCachedTerminal, getCachedTerminal } from '@/features/terminal/terminal-cache-lifecycle';
import { launchTerminal } from '@/lib/api/launch';
import { useSandboxStore, type LogEntry } from '@/store/sandbox';
import { isLaunchStatusLive } from './derive-launch-control';

interface Props {
  scopeKey: string;
  processName: string;
  entries: LogEntry[];
}

const textOf = (entries: LogEntry[]) => entries.map((entry) => entry.data).join('');

/** `replays` counts old output still being drawn: xterm answers its queries, and the program must not get those. */
function connect(
  term: Terminal,
  api: ReturnType<typeof launchTerminal>,
  replays: RefObject<number>,
  setFailed: (value: boolean) => void,
) {
  let closed = false;
  let pending = '';
  let size: [number, number] | undefined = [term.cols, term.rows];
  let run: string | undefined;
  let writing = false;
  const flush = async () => {
    if (!run || writing || closed) return;
    writing = true;
    try {
      while (!closed && (size || pending)) {
        const input = { run, data: pending, size };
        pending = '';
        size = undefined;
        await api.write(input);
      }
    } catch {
      if (!closed) setFailed(true);
      closed = true;
    } finally {
      writing = false;
    }
  };
  void api.attach().then(
    (id) => {
      if (closed) return;
      setFailed(false);
      run = id;
      void flush();
    },
    () => {
      if (!closed) setFailed(true);
    },
  );
  const input = term.onData((data) => {
    if (closed || replays.current) return;
    pending += data;
    void flush();
  });
  const resize = term.onResize(({ cols, rows }) => {
    size = [cols, rows];
    void flush();
  });
  return () => {
    closed = true;
    input.dispose();
    resize.dispose();
  };
}

function useInput(id: string, scope: string, name: string, live: boolean, replays: RefObject<number>) {
  const port = useKnownDaemonPort();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const term = getCachedTerminal(id)?.term;
    if (!term) return;
    term.options.disableStdin = !live;
    if (port == null || !live) return;
    return connect(term, launchTerminal(port, scope, name), replays, setFailed);
  }, [id, scope, name, port, live, replays, attempt]);
  return failed && live ? (
    <Button
      data-testid="launch-retry"
      className="absolute bottom-2 right-2"
      size="xs"
      variant="outline"
      onClick={() => retry(attempt + 1)}
    >
      Input unavailable. Retry
    </Button>
  ) : null;
}

/** Draws the output that is new since the last render, and counts the old output that is still being drawn. */
function useOutput(id: string, entries: LogEntry[], replays: RefObject<number>) {
  const cursor = useRef<number | null>(null);
  useEffect(
    () => () => {
      disposeCachedTerminal(id);
      cursor.current = null;
      replays.current = 0;
    },
    [id, replays],
  );
  useEffect(() => {
    const term = getCachedTerminal(id)?.term;
    if (!term) return;
    if (!entries.length && cursor.current) {
      term.write('\x1bc');
      cursor.current = 0;
    }
    const opened = cursor.current === null;
    const fresh = entries.filter((entry) => entry.seq > (cursor.current ?? 0));
    const old = fresh.filter((entry) => opened || entry.replayed);
    if (old.length) {
      replays.current += 1;
      term.write(textOf(old), () => {
        replays.current -= 1;
      });
    }
    if (old.length < fresh.length) term.write(textOf(fresh.filter((entry) => !old.includes(entry))));
    cursor.current = entries[entries.length - 1]?.seq ?? cursor.current ?? 0;
  }, [id, entries, replays]);
}

/** Ends the output with a line that says the program is gone. */
function useExitLine(id: string, status: LaunchProcessStatus | undefined, hasOutput: boolean) {
  const shown = useRef(false);
  const ran = useRef(false);
  const over = status === 'stopped' || status === 'failed';
  const live = isLaunchStatusLive(status);
  useEffect(() => {
    if (live) {
      ran.current = true;
      shown.current = false;
      return;
    }
    if (!over || shown.current || !(ran.current || hasOutput)) return;
    getCachedTerminal(id)?.term.write(PROCESS_EXITED);
    shown.current = true;
  }, [id, live, over, hasOutput]);
}

export default function LaunchTerminal({ scopeKey, processName, entries }: Props) {
  const id = useId();
  const replays = useRef(0);
  const status = useSandboxStore((s) => s.processStatuses[scopeKey]?.[processName]);
  const error = useInput(id, scopeKey, processName, isLaunchStatusLive(status), replays);
  useOutput(id, entries, replays);
  useExitLine(id, status, entries.length > 0);
  return (
    <div data-testid="run-console-log-lines" className="relative min-h-0 flex-1">
      <TerminalInstance terminalId={id} source={processName} visible />
      {error}
    </div>
  );
}
