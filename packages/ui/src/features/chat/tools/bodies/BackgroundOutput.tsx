/**
 * A background command's output, read while its row is open. The daemon names a
 * task by its own id, so the task is found by the call that started it; its
 * output is re-read while it runs, and after a read that failed.
 */
import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useState } from 'react';
import { listBackgroundTasks, readBackgroundTaskOutput, type BackgroundTaskOutput } from '@/lib/api/background-tasks';
import { errorMessage } from '@/lib/error-message';
import { useChatId } from '../chat-tool-context';
import { TerminalBody } from './TerminalBody';
import { BodyNote } from './Surface';

const REFRESH_MS = 2000;
/** The longest wait after reads that failed, each twice the last. */
const RETRY_MAX_MS = 30_000;

interface Reading {
  output: BackgroundTaskOutput | null;
  error: string | null;
}

function useBackgroundOutput(chatId: string | undefined, toolCallId: string): Reading & { retry: () => void } {
  const [reading, setReading] = useState<Reading>({ output: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!chatId || chatId.startsWith('__LOCALID_')) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    let wait = REFRESH_MS;
    const read = async () => {
      try {
        const task = (await listBackgroundTasks(chatId)).find((entry) => entry.toolUseId === toolCallId);
        const output = task ? await readBackgroundTaskOutput(chatId, task.id) : null;
        if (!active) return;
        setReading({ output, error: null });
        wait = REFRESH_MS;
        if (task?.status === 'running') timer = setTimeout(() => void read(), REFRESH_MS);
      } catch (error) {
        if (!active) return;
        setReading((last) => ({ ...last, error: errorMessage(error) }));
        timer = setTimeout(() => void read(), wait);
        wait = Math.min(wait * 2, RETRY_MAX_MS);
      }
    };
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [chatId, toolCallId, attempt]);
  return { ...reading, retry: () => setAttempt((n) => n + 1) };
}

export function BackgroundOutput({
  toolCallId,
  command,
  launch,
}: {
  toolCallId: string;
  command: string;
  launch: string;
}) {
  const { output, error, retry } = useBackgroundOutput(useChatId(), toolCallId);
  return (
    <div data-testid={`chat-background-output-${toolCallId}`}>
      {/* A task the daemon no longer holds leaves what the CLI said when it started it. */}
      <TerminalBody id={toolCallId} command={command} output={output?.text ?? launch} />
      {output?.truncated && <BodyNote testId="chat-background-output-truncated">The last 1 MB of its output.</BodyNote>}
      {error && (
        <div data-testid="chat-background-output-error">
          <StateRow
            state="failed"
            message="Couldn’t load the output"
            reason={error}
            onRetry={retry}
            testId="chat-background-output-retry"
          />
        </div>
      )}
    </div>
  );
}
