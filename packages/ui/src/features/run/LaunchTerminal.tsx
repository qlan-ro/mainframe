import { useEffect, useId, useRef, useState } from 'react';
import type { Terminal } from '@xterm/xterm';
import { Button } from '@/components/ui/button';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { TerminalInstance } from '@/features/terminal/TerminalInstance';
import { disposeCachedTerminal, getCachedTerminal } from '@/features/terminal/terminal-cache-lifecycle';
import { launchTerminal } from '@/lib/api/launch';
import { useSandboxStore, type LogEntry } from '@/store/sandbox';
import { isLaunchStatusLive } from './derive-launch-control';

interface Props {
  scopeKey: string;
  processName: string;
  entries: LogEntry[];
}

function connect(term: Terminal, api: ReturnType<typeof launchTerminal>, setFailed: (value: boolean) => void) {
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
    if (closed) return;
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

function useInput(id: string, scope: string, name: string) {
  const port = useKnownDaemonPort();
  const status = useSandboxStore((s) => s.processStatuses[scope]?.[name]);
  const live = isLaunchStatusLive(status);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const term = getCachedTerminal(id)?.term;
    if (!term) return;
    term.options.disableStdin = !live;
    if (port == null || !live) return;
    return connect(term, launchTerminal(port, scope, name), setFailed);
  }, [id, scope, name, port, live, attempt]);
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

export default function LaunchTerminal({ scopeKey, processName, entries }: Props) {
  const id = useId();
  const cursor = useRef(0);
  const error = useInput(id, scopeKey, processName);
  useEffect(
    () => () => {
      disposeCachedTerminal(id);
      cursor.current = 0;
    },
    [id],
  );
  useEffect(() => {
    const term = getCachedTerminal(id)?.term;
    if (!term) return;
    if (!entries.length && cursor.current) {
      term.write('\x1bc');
      cursor.current = 0;
    }
    const newest = entries[entries.length - 1]?.seq ?? 0;
    if (newest <= cursor.current) return;
    term.write(
      entries
        .filter((entry) => entry.seq > cursor.current)
        .map((entry) => entry.data)
        .join(''),
    );
    cursor.current = newest;
  }, [id, entries]);
  return (
    <div data-testid="run-console-log-lines" className="relative min-h-0 flex-1">
      <TerminalInstance terminalId={id} source={processName} visible />
      {error}
    </div>
  );
}
