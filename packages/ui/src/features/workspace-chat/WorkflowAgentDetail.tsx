/**
 * A Claude workflow agent in its Agent tab (R13, W8): the header with its title,
 * kind and status, then its prompt, its steps from its own transcript, and its
 * result, live while it runs. Where its history is partial or missing the tab
 * says so plainly (`workflow-agent-view`). There is no Stop: a workflow's agents
 * have no task of their own, only the run does, and the run's Stop stays on its
 * Activity row.
 */
import { useMemo, type ReactNode } from 'react';
import { Bot } from 'lucide-react';
import type { ClaudeWorkflowAgent, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AgentOutcome } from '@/features/chat/messages/turn/agent-outcome';
import { AgentWorldProvider } from '@/features/chat/messages/turn/agent-world';
import { HistoricalAgentSteps } from '@/features/chat/messages/turn/HistoricalAgentSteps';
import { TranscriptScopeProvider } from '@/features/chat/messages/turn/transcript-scope';
import { OwnChatStateProvider } from '@/features/chat/runtime/own-chat-state';
import { sessionRuns } from './agent-status';
import { AgentStatusLabel, ConversationHeader } from './ConversationHeader';
import { OwnFiles } from './OwnFiles';
import { SubagentScroller } from './SubagentScroller';
import { ProseBlock, TextBlock } from './SubagentTextBlocks';
import { useWorkflowAgentFiles, type WorkflowAgentFilesState } from './use-workflow-agent-files';
import {
  NOTE_TEXT,
  agentHistory,
  agentProgressKey,
  agentPrompt,
  agentResult,
  isLiveAgent,
  isRunLive,
  workflowAgentKind,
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
          <OwnFiles chatId={chatId}>{children}</OwnFiles>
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
  return (
    <>
      <ConversationHeader
        testId={`workspace-agent-header-${testKey}`}
        glyph={<Bot aria-hidden />}
        title={title}
        kind={workflowAgentKind(run, agent)}
      >
        {status && <AgentStatusLabel status={status} testId={`workspace-agent-status-${testKey}`} />}
      </ConversationHeader>
      <SubagentScroller label={title}>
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

/** Prompt, then the steps or why there are none, then the result. */
function AgentBody({ chatId, run, agent, testKey, read }: AgentBodyProps) {
  const { files, error, retry, shown } = read;
  const history = agentHistory(run, agent, files);
  const result = agentResult(agent, files);
  const prompt = agentPrompt(agent, files);
  const ResultBlock = result?.verbatim ? TextBlock : ProseBlock;
  return (
    <>
      <ProseBlock label="Prompt" testId={`workspace-agent-brief-${testKey}`} source={prompt} />
      {error && files === undefined && (
        <div role="alert" className="text-xs text-muted-foreground">
          Could not load this agent.
          <Button data-testid={`workspace-agent-retry-${testKey}`} variant="ghost" size="sm" onClick={retry}>
            Retry
          </Button>
        </div>
      )}
      {!error && files === undefined && history.note === null && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading the workflow agent…
        </p>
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
        <ResultBlock
          label={result.preview ? 'Result (preview)' : result.label}
          testId={`workspace-agent-result-${testKey}`}
          source={result.text}
        />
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
