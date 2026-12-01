/**
 * A workflow agent's saved files for its Agent tab, read on demand: once when the
 * tab first shows, and again when the agent did something new while the tab is in
 * front. A hidden tab reads nothing until it shows again.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ClaudeWorkflowAgentFiles } from '@qlan-ro/mainframe-types';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getWorkflowAgentFiles } from '@/lib/api/chats';

export interface WorkflowAgentFilesState {
  files?: ClaudeWorkflowAgentFiles;
  /** The last read failed; `files` keeps what an earlier one returned. */
  error: boolean;
  retry: () => void;
  /** Changes as `progressKey` does, but only while the tab is in front. */
  shownKey: string;
}

export function useWorkflowAgentFiles(
  chatId: string,
  runId: string | undefined,
  agentId: string,
  progressKey: string,
  active: boolean,
): WorkflowAgentFilesState {
  const port = useKnownDaemonPort();
  const [shownKey, setShownKey] = useState(progressKey);
  if (active && shownKey !== progressKey) setShownKey(progressKey);
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<{ files?: ClaudeWorkflowAgentFiles; error: boolean }>({ error: false });
  useEffect(() => {
    if (port === null || !runId || !agentId) return;
    let cancelled = false;
    getWorkflowAgentFiles(port, chatId, runId, agentId).then(
      (files) => {
        if (!cancelled) setRead({ files, error: false });
      },
      () => {
        if (!cancelled) setRead((previous) => ({ files: previous.files, error: true }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [port, chatId, runId, agentId, shownKey, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...read, retry, shownKey };
}
