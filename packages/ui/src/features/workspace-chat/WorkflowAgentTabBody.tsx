/**
 * WorkflowAgentTabBody — the Agent tab of a Claude workflow's agent (R13, W8).
 * It keeps the chat attached, so the run's snapshots keep arriving, and finds
 * the agent by its run's task id and its index. After a reload or a session
 * switch the chat's runs are read again; a run that is not among them says so,
 * and a read that failed offers Retry. A run is shown running only while the
 * daemon holds its task (`withTaskEvidence`).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import type { ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useControllerState } from '@/features/chat/runtime/use-chat-thread-runtime';
import { useChatController } from '@/features/sessions/runtime/use-chat-controller';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { getChatWorkflowRuns } from '@/lib/api/chats';
import { ConversationHeader } from './ConversationHeader';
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
          <ConversationHeader
            testId={`workspace-agent-header-${testKey}`}
            glyph={<Bot aria-hidden />}
            title={title}
            kind="Workflow agent"
          />
          <RunStatus read={read} retry={retry} testKey={testKey} />
        </>
      )}
    </div>
  );
}

function RunStatus({ read, retry, testKey }: { read: RunRead; retry: () => void; testKey: string }) {
  if (read.state === 'failed') {
    return (
      <div role="alert" className="px-[22px] pt-3 text-xs text-muted-foreground">
        Could not load this workflow run.
        <Button data-testid={`workspace-agent-run-retry-${testKey}`} variant="ghost" size="sm" onClick={retry}>
          Retry
        </Button>
      </div>
    );
  }
  return (
    <p role="status" className="px-[22px] pt-3 text-sm text-muted-foreground">
      {read.state === 'loading'
        ? 'Loading the workflow agent…'
        : 'This workflow run is no longer in the chat’s history.'}
    </p>
  );
}
