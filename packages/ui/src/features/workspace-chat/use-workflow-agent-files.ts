/**
 * A workflow agent's saved files for its Agent tab, read on demand: once when the
 * tab first shows, and again when the agent did something new while the tab is in
 * front. A hidden tab reads nothing until it shows, even one that mounted hidden or
 * whose agent's native id arrives or changes meanwhile: the tab keeps the target it
 * last showed.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ClaudeWorkflowAgentFiles } from '@qlan-ro/mainframe-types';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getWorkflowAgentFiles } from '@/lib/api/chats';

/** Which agent the tab reads, and how far it had got (`agentProgressKey`, which names the run and agent too). */
export interface WorkflowAgentTarget {
  runId?: string;
  agentId: string;
  progressKey: string;
}

export interface WorkflowAgentFilesState {
  /** The shown target's files; another agent's never stand in for them. */
  files?: ClaudeWorkflowAgentFiles;
  /** The last read failed; `files` keeps what an earlier read of the same agent returned. */
  error: boolean;
  retry: () => void;
  /** Follows the snapshot's target, but only while the tab is in front. */
  shown: WorkflowAgentTarget;
}

const agentOf = (target: WorkflowAgentTarget) => `${target.runId ?? ''}/${target.agentId}`;

interface Read {
  agent: string;
  files?: ClaudeWorkflowAgentFiles;
  error: boolean;
}

export function useWorkflowAgentFiles(
  chatId: string,
  target: WorkflowAgentTarget,
  active: boolean,
): WorkflowAgentFilesState {
  const port = useKnownDaemonPort();
  const [shown, setShown] = useState(target);
  if (active && shown.progressKey !== target.progressKey) setShown(target);
  // A tab mounted hidden (a restored tab, or one switched away from before its run was found) has shown nothing yet.
  const [seen, setSeen] = useState(active);
  if (active && !seen) setSeen(true);
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<Read>({ agent: '', error: false });
  useEffect(() => {
    if (!seen || port === null || !shown.runId || !shown.agentId) return;
    const agent = agentOf(shown);
    let cancelled = false;
    getWorkflowAgentFiles(port, chatId, shown.runId, shown.agentId).then(
      (files) => {
        if (!cancelled) setRead({ agent, files, error: false });
      },
      () => {
        if (!cancelled)
          setRead((previous) => ({ agent, files: previous.agent === agent ? previous.files : undefined, error: true }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [seen, port, chatId, shown, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const current = read.agent === agentOf(shown) ? read : undefined;
  return { files: current?.files, error: current?.error ?? false, retry, shown };
}
