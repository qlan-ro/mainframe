import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { TerminalInstance } from '@/features/terminal/TerminalInstance';
import { PROCESS_EXITED, disposeCachedTerminal, getCachedTerminal } from '@/features/terminal/terminal-cache-lifecycle';
import { launchTerminal } from '@/lib/api/launch';
import { failureDetails } from '@/lib/toast-failure';
import { mfToast } from '@/lib/toast';
import { useSandboxStore, type LogEntry } from '@/store/sandbox';
import { isLaunchStatusLive } from './derive-launch-control';
import { connectInput, leftoverText, type TypedInput } from './launch-input';

interface Props {
  scopeKey: string;
  processName: string;
  entries: LogEntry[];
}

const textOf = (entries: LogEntry[]) => entries.map((entry) => entry.data).join('');

function useInput(id: string, scope: string, name: string, live: boolean, replays: RefObject<number>) {
  const port = useKnownDaemonPort();
  const typed = useRef<TypedInput>({ data: '' });
  const [failed, setFailed] = useState(false);
  const [lost, setLost] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const term = getCachedTerminal(id)?.term;
    if (!term) return;
    term.options.disableStdin = !live;
    if (!live) {
      if (typed.current.data) setLost(leftoverText(typed.current));
      typed.current = { data: '' };
    }
    if (port == null || !live) return;
    const api = launchTerminal(port, scope, name);
    return connectInput({ term, api, typed: typed.current, replays, setFailed, setLost });
  }, [id, scope, name, port, live, replays, attempt]);
  return { failed: failed && live, lost, setLost, retry: () => setAttempt(attempt + 1) };
}

/** What stands over the output while input does not get through, or once it no longer can. */
function InputNotice({ failed, lost, setLost, retry }: ReturnType<typeof useInput>) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(lost);
      setLost('');
    } catch (error) {
      mfToast.error('Couldn’t copy the text', failureDetails(error, 'The clipboard isn’t available.'));
    }
  }
  if (!failed && !lost) return null;
  return (
    <div className="absolute right-2 bottom-2 flex gap-2">
      {lost && (
        <Button data-testid="launch-copy-unsent" size="xs" variant="outline" onClick={() => void copy()}>
          Copy the text that was not sent
        </Button>
      )}
      {failed && (
        <Button data-testid="launch-retry" size="xs" variant="outline" onClick={retry}>
          Input unavailable. Retry
        </Button>
      )}
    </div>
  );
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
        // A terminal thrown away in the meantime was already taken off the count.
        if (getCachedTerminal(id)?.term === term) replays.current -= 1;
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
  const input = useInput(id, scopeKey, processName, isLaunchStatusLive(status), replays);
  useOutput(id, entries, replays);
  useExitLine(id, status, entries.length > 0);
  return (
    <div data-testid="run-console-log-lines" className="relative min-h-0 flex-1">
      <TerminalInstance terminalId={id} source={processName} visible />
      <InputNotice {...input} />
    </div>
  );
}
