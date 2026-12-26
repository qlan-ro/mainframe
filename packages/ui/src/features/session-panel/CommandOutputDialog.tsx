/**
 * CommandOutputDialog — a background command's output, read when it opens,
 * while the command runs and when it ends. Its transcript row holds only what the call
 * answered when it started; the output moves into that row with the transcript
 * redesign (T1a), and this goes.
 */
import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { BackgroundTaskOutput } from '@/lib/api/background-tasks';
import { errorMessage } from '@/lib/error-message';
import { ActivitySpinner } from './ActivitySpinner';

interface CommandOutputDialogProps {
  title: string;
  command?: string;
  read: () => Promise<BackgroundTaskOutput>;
  /** The command still runs, so its output is read again. */
  running: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Puts focus back; the control that opened it may be gone by then. */
  returnFocus: () => void;
}

const REFRESH_MS = 2000;
/** Rounded scroll positions still count as the end. */
const END_SLACK = 4;

interface Reading {
  output: BackgroundTaskOutput | null;
  error: string | null;
}

/** Read again and again while the command runs, and once more when it ends. */
function useOutput(read: () => Promise<BackgroundTaskOutput>, running: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [reading, setReading] = useState<Reading>({ output: null, error: null });
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = async () => {
      try {
        const output = await read();
        if (active) setReading({ output, error: null });
      } catch (error) {
        if (active) setReading((last) => ({ ...last, error: errorMessage(error) }));
      }
      if (active && running) timer = setTimeout(() => void next(), REFRESH_MS);
    };
    void next();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [read, running, attempt]);
  return { ...reading, retry: () => setAttempt((n) => n + 1) };
}

/** Opens at the end and stays there as text arrives, unless the reader scrolled up. */
function OutputText({ text }: { text: string }) {
  const box = useRef<HTMLPreElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    if (box.current && following.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  return (
    <pre
      ref={box}
      data-testid="session-panel-output-text"
      // Scrolls, so it takes the arrow keys.
      tabIndex={0}
      onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
        following.current = scrollHeight - scrollTop - clientHeight <= END_SLACK;
      }}
      className="max-h-[60vh] overflow-auto rounded-md bg-muted/50 p-3 font-mono text-xs wrap-break-word whitespace-pre-wrap focus-visible:focus-line"
    >
      {text}
    </pre>
  );
}

/** Mounted while the dialog is open, so each opening reads afresh. */
function OutputBody({ read, running }: Pick<CommandOutputDialogProps, 'read' | 'running'>) {
  const { output, error, retry } = useOutput(read, running);
  if (!output && !error)
    return (
      <StateRow state="loading" message="Loading the output…" onRetry={retry} testId="session-panel-output-retry" />
    );
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {output?.truncated && (
        <p data-testid="session-panel-output-truncated" className="text-xs text-muted-foreground">
          The start is left out. This is the last 1 MB.
        </p>
      )}
      {output?.text && <OutputText text={output.text} />}
      {output && !output.text && <p className="text-muted-foreground">{running ? 'No output yet' : 'No output'}</p>}
      {error && (
        <StateRow
          state="failed"
          message="Couldn’t read the output"
          reason={error}
          onRetry={retry}
          testId="session-panel-output-retry"
        />
      )}
      {running && (
        <p
          data-testid="session-panel-output-running"
          className="flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <ActivitySpinner />
          Still running
        </p>
      )}
    </div>
  );
}

export function CommandOutputDialog({
  title,
  command,
  read,
  running,
  open,
  onOpenChange,
  returnFocus,
}: CommandOutputDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="session-panel-output-dialog"
        className="gap-4 sm:max-w-2xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle fade className="pr-8">
            {title}
          </DialogTitle>
          <DialogDescription className="text-xs wrap-break-word">
            {command && command !== title ? <code className="font-mono">{command}</code> : 'Background command'}
          </DialogDescription>
        </DialogHeader>
        <OutputBody read={read} running={running} />
      </DialogContent>
    </Dialog>
  );
}
