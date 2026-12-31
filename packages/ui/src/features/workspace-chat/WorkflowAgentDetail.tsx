import { StateRow } from '@/features/shared/StateRow';
import { useMemo, type ReactNode } from 'react';

import type { ClaudeWorkflowAgent, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AgentOutcome } from '@/features/chat/messages/turn/agent-outcome';
import { AgentWorldProvider } from '@/features/chat/messages/turn/agent-world';
import { HistoricalAgentSteps } from '@/features/chat/messages/turn/HistoricalAgentSteps';
import { TranscriptScopeProvider } from '@/features/chat/messages/turn/transcript-scope';
import { OwnChatStateProvider } from '@/features/chat/runtime/own-chat-state';
import { sessionRuns } from './agent-status';
import { AgentStatusLabel, ConversationFooter } from './ConversationFooter';
import { AgentBrief } from './AgentBrief';
import { OwnFiles } from './OwnFiles';
import { useAgentPageBar } from '@/features/chat/agent-pages';
import { SubagentScroller } from './SubagentScroller';
import { ModelFact } from './ModelFact';
import { ProseAnswer, TextAnswer } from './SubagentTextBlocks';
import { useWorkflowAgentFiles, type WorkflowAgentFilesState } from './use-workflow-agent-files';
import {
  NOTE_TEXT,
  agentHistory,
  agentProgressKey,
  agentPrompt,
  agentResult,
  isLiveAgent,
  isRunLive,
  workflowAgentStatus,
} from './workflow-agent-view';

const NO_PENDING: ReadonlySet<string> = new Set();

function outcomeOf(run: ClaudeWorkflowRun, agent: ClaudeWorkflowAgent): AgentOutcome {
  if (agent.state === 'error') return 'failed';
  if (agent.state === 'done') return 'done';
  return isRunLive(run) && isLiveAgent(agent) ? 'going' : 'unknown';
}

function Scope({ chatId, state, children }: { chatId: string; state: ChatThreadState; children: ReactNode }) {
  const scope = useMemo(() => ({ rootThreadId: chatId, chatId, ancestors: [], pendingToolIds: NO_PENDING }), [chatId]);
  const runs = sessionRuns(state);
  const adapterId = state.chatConfig?.adapterId;
  const world = useMemo(() => ({ runs, tasks: null, live: false, adapterId }), [runs, adapterId]);
  return (
    <TranscriptScopeProvider value={scope}>
      <AgentWorldProvider value={world}>
        <OwnChatStateProvider value={state}>
          <OwnFiles chatId={chatId} chat={state.chatConfig}>
            {children}
          </OwnFiles>
        </OwnChatStateProvider>
      </AgentWorldProvider>
    </TranscriptScopeProvider>
  );
}

export interface WorkflowAgentDetailProps {
  chatId: string;
  state: ChatThreadState;
  run: ClaudeWorkflowRun;
  agent: ClaudeWorkflowAgent;
  testKey: string;
  active: boolean;
}

export function WorkflowAgentDetail({ chatId, state, run, agent, testKey, active }: WorkflowAgentDetailProps) {
  const target = { runId: run.runId, agentId: agent.agentId, progressKey: agentProgressKey(run, agent) };
  const read = useWorkflowAgentFiles(chatId, target, active);
  const status = workflowAgentStatus(run, agent);
  const title = agent.label || 'Workflow agent';
  const working = status === 'running';
  useAgentPageBar({ title, working });
  return (
    <>
      <ConversationFooter
        testId={`workspace-agent-footer-${testKey}`}
        title={title}
        facts={[
          'Workflow agent',
          run.workflowName,
          agent.model && <ModelFact key="model" id={agent.model} adapterId={state.chatConfig?.adapterId} />,
          'read-only',
        ]}
      >
        {status && (
          <AgentStatusLabel
            status={status}
            timing={status === 'completed' ? { startedAt: 0, completedAt: agent.durationMs } : undefined}
            testId={`workspace-agent-status-${testKey}`}
          />
        )}
      </ConversationFooter>
      <SubagentScroller label={title} working={working}>
        <Scope chatId={chatId} state={state}>
          <AgentBody chatId={chatId} run={run} agent={agent} testKey={testKey} read={read} />
        </Scope>
      </SubagentScroller>
    </>
  );
}

interface AgentBodyProps {
  chatId: string;
  run: ClaudeWorkflowRun;
  agent: ClaudeWorkflowAgent;
  testKey: string;
  read: WorkflowAgentFilesState;
}

/** What it was asked, then the steps or why there are none, then its answer. */
function AgentBody({ chatId, run, agent, testKey, read }: AgentBodyProps) {
  const { files, error, retry, shown } = read;
  const history = agentHistory(run, agent, files);
  const result = agentResult(agent, files);
  const prompt = agentPrompt(agent, files);
  const ResultAnswer = result?.verbatim ? TextAnswer : ProseAnswer;
  return (
    <>
      <AgentBrief rowKey={testKey} testId={`workspace-agent-brief-${testKey}`} source={prompt} />
      {error && files === undefined && (
        <StateRow
          state="failed"
          message="Couldn’t load this agent"
          reason="The worker didn’t send its steps"
          onRetry={retry}
          testId={`workspace-agent-retry-${testKey}`}
        />
      )}
      {!error && files === undefined && history.note === null && (
        <StateRow
          state="loading"
          message="Loading the workflow agent…"
          onRetry={retry}
          testId={`workspace-agent-retry-${testKey}`}
        />
      )}
      {history.steps && shown.runId && (
        <AgentSteps chatId={chatId} run={run} agent={agent} shown={shown} prompt={prompt} result={result?.text ?? ''} />
      )}
      {history.note && (
        <p
          role="note"
          data-testid={`workspace-agent-history-${testKey}`}
          data-note={history.note}
          className="mt-0.5 mb-1.5 text-control text-muted-foreground"
        >
          {NOTE_TEXT[history.note]}
        </p>
      )}
      {result && (
        <>
          <ResultAnswer testId={`workspace-agent-result-${testKey}`} source={result.text} />
          {result.preview && (
            <p role="note" className="text-xs text-muted-foreground">
              This is a preview. The full answer wasn’t saved.
            </p>
          )}
        </>
      )}
    </>
  );
}

interface AgentStepsProps {
  chatId: string;
  run: ClaudeWorkflowRun;
  agent: ClaudeWorkflowAgent;
  shown: WorkflowAgentFilesState['shown'];
  prompt: string;
  result: string;
}

/** The agent's steps from the transcript the tab last showed: a hidden tab never moves them to another attempt. */
function AgentSteps({ chatId, run, agent, shown, prompt, result }: AgentStepsProps) {
  return (
    <HistoricalAgentSteps
      chatId={chatId}
      bare
      messages={[]}
      messageId={`workflow-${run.taskId}`}
      toolCallId={`workflow-${run.taskId}-${agent.index}`}
      nativeAgentId={shown.agentId}
      workflowRunId={shown.runId}
      liveKey={shown.progressKey}
      outcome={outcomeOf(run, agent)}
      prompt={prompt}
      result={result}
    />
  );
}
