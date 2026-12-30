/**
 * WorkflowAgentTabBody — the Agent tab of a Claude workflow's agent (R13, W8).
 * It keeps the chat attached, so the run's snapshots keep arriving, and finds
 * the agent by its run's task id and its index. After a reload or a session
 * switch the chat's runs are read again; a run that is not among them says so,
 * and a read that failed offers Retry. A run is shown running only while the
 * daemon holds its task (`withTaskEvidence`).
 */
import { StateRow } from '@/features/shared/StateRow';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { useControllerState } from '@/features/chat/runtime/use-chat-thread-runtime';
import { useChatController } from '@/features/sessions/runtime/use-chat-controller';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { ChatSelectionToolbar } from '@/features/chat/thread/ChatSelectionToolbar';
import { useOnAgentPage } from '@/features/chat/agent-pages';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { getChatWorkflowRuns } from '@/lib/api/chats';
import { ConversationFooter } from './ConversationFooter';
import { useHoldConversation } from './mounted-conversations';
import { focusInTab } from './tab-focus';
import { useKeepAttached } from './use-conversation-thread';
import { WorkflowAgentDetail } from './WorkflowAgentDetail';
import { withTaskEvidence } from './workflow-agent-view';

const ignore = () => undefined;

/** The daemon's list read once: loading, read (the run, or `null` when the list lacks it), or failed. */
type RunRead = { state: 'loading' } | { state: 'read'; run: ClaudeWorkflowRun | null } | { state: 'failed' };

/** The chat's run, or, while the chat has not got it, the daemon's list read once (again on `retry`). */
function useRun(chatId: string, taskId: string, held: ClaudeWorkflowRun | undefined) {
  const port = useDaemonPort();
  const [read, setRead] = useState<RunRead>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const missing = held === undefined;
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    getChatWorkflowRuns(port, chatId).then(
      (runs) => {
        if (!cancelled) setRead({ state: 'read', run: runs.find((run) => run.taskId === taskId) ?? null });
      },
      () => {
        if (!cancelled) setRead({ state: 'failed' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [port, chatId, taskId, missing, attempt]);
  const retry = useCallback(() => {
    setRead({ state: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return { read: held ? ({ state: 'read', run: held } as const) : read, retry };
}

export interface WorkflowAgentTabBodyProps {
  tabId: string;
  chatId: string;
  taskId: string;
  agentIndex: number;
  title: string;
  active: boolean;
}

export function WorkflowAgentTabBody({ tabId, chatId, taskId, agentIndex, title, active }: WorkflowAgentTabBodyProps) {
  const root = useRef<HTMLDivElement>(null);
  const onPage = useOnAgentPage();
  // As a sub-agent's tab: no Find of its own, and the chat's Find must not open on another transcript.
  const inTab = useCallback(() => active && focusInTab(tabId, root.current), [active, tabId]);
  useShortcutAction('chat.find', ignore, inTab);
  const controller = useChatController(chatId, useDaemonPort());
  useKeepAttached(controller);
  useHoldConversation(chatId);
  const state = useControllerState(controller);
  const { read, retry } = useRun(chatId, taskId, state.workflowRuns[taskId]);
  const found = read.state === 'read' ? read.run : null;
  const taskHeld = state.backgroundTasks[taskId] !== undefined;
  const run = useMemo(() => found && withTaskEvidence(found, taskHeld), [found, taskHeld]);
  const agent = run?.agents.find((candidate) => candidate.index === agentIndex);
  const testKey = `${taskId}-${agentIndex}`;
  return (
    <div ref={root} data-testid={`workspace-agent-${testKey}`} className="flex h-full min-h-0 flex-col text-foreground">
      {run && agent ? (
        <WorkflowAgentDetail chatId={chatId} state={state} run={run} agent={agent} testKey={testKey} active={active} />
      ) : (
        <>
          <ConversationFooter testId={`workspace-agent-footer-${testKey}`} title={title} facts={['Workflow agent']} />
          <RunStatus read={read} retry={retry} testKey={testKey} />
        </>
      )}
      {!onPage && <ChatSelectionToolbar scopeRef={root} />}
    </div>
  );
}

function RunStatus({ read, retry, testKey }: { read: RunRead; retry: () => void; testKey: string }) {
  return (
    <div className="px-6 pt-3">
      {read.state === 'failed' ? (
        <StateRow
          state="failed"
          message="Couldn’t load this workflow run"
          reason="The worker didn’t send it"
          onRetry={retry}
          testId={`workspace-agent-run-retry-${testKey}`}
        />
      ) : read.state === 'loading' ? (
        <StateRow
          state="loading"
          message="Loading the workflow agent…"
          onRetry={retry}
          testId={`workspace-agent-run-retry-${testKey}`}
        />
      ) : (
        <StateRow state="empty" message="This workflow run is no longer in the session’s history" />
      )}
    </div>
  );
}
