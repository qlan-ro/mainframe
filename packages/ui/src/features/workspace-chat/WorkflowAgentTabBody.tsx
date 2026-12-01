/**
 * WorkflowAgentTabBody — the Agent tab of a Claude workflow's agent (R13, W8).
 * It keeps the chat attached, so the run's snapshots keep arriving, and finds
 * the agent by its run's task id and its index. After a reload or a session
 * switch the chat's runs are read again; a run that is not among them says so.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import type { ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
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

const ignore = () => undefined;

/** The chat's run, or, while the chat has not got it, the daemon's list read once: `null` when that lacks it too. */
function useRun(chatId: string, taskId: string, held: ClaudeWorkflowRun | undefined) {
  const port = useDaemonPort();
  const [read, setRead] = useState<ClaudeWorkflowRun | null | undefined>(undefined);
  const missing = held === undefined;
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    getChatWorkflowRuns(port, chatId).then(
      (runs) => {
        if (!cancelled) setRead(runs.find((run) => run.taskId === taskId) ?? null);
      },
      () => {
        if (!cancelled) setRead(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [port, chatId, taskId, missing]);
  return held ?? read;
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
  const run = useRun(chatId, taskId, state.workflowRuns[taskId]);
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
          <p role="status" className="px-[22px] pt-3 text-sm text-muted-foreground">
            {run === undefined
              ? 'Loading the workflow agent…'
              : 'This workflow run is no longer in the chat’s history.'}
          </p>
        </>
      )}
    </div>
  );
}
