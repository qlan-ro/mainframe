import { StateRow } from '@/features/shared/StateRow';
import { FieldMessage } from '@/components/ui/field-feedback';
import { ConversationMenu } from './ConversationMenu';
import { ProseBlock, TextBlock } from './SubagentTextBlocks';
import { ConversationExportButton } from './ConversationExportButton';
import { useCallback, useMemo, useRef, type ReactNode } from 'react';
import type {
  TranscriptMessage,
  TranscriptToolCallPart,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

import { TranscriptScopeProvider } from '@/features/chat/messages/turn/transcript-scope';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useControllerState } from '@/features/chat/runtime/use-chat-thread-runtime';
import { useNativeThreadMessages } from '@/features/chat/runtime/use-native-thread-messages';
import { HistoricalAgentSteps } from '@/features/chat/messages/turn/HistoricalAgentSteps';
import {
  hasEarlierSteps,
  resumedAgentId,
  subagentFact,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-facts';
import { AgentSteps } from '@/features/chat/messages/turn/AgentSteps';
import { AgentWorldProvider } from '@/features/chat/messages/turn/agent-world';
import { readAgentWork, type AgentWork, type AgentWorld } from '@/features/chat/messages/turn/agent-work';
import { asToolPart, chatTurns, holderLive } from '@/features/chat/messages/turn/chat-turns';
import { OwnChatStateProvider } from '@/features/chat/runtime/own-chat-state';
import { TurnCache } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-cache';
import { backgroundStopKey, useStop } from '@/features/session-panel/use-stop';
import { useChatController } from '@/features/sessions/runtime/use-chat-controller';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { taskStop, useTaskStops } from '@/features/session-panel/task-stop';
import {
  describeAgent,
  isBackgroundLaunch,
  isCodexAgent,
  isFailed,
  ownTasks,
  pendingCalls,
  sessionRuns,
  stoppableTask,
} from './agent-status';
import { AgentStatusLabel, ConversationFooter, StopButton } from './ConversationFooter';
import type { SubagentCall } from '@qlan-ro/mainframe-client-core/transcript/view-model/find-subagent-call';
import { useHoldConversation } from './mounted-conversations';
import { OwnFiles } from './OwnFiles';
import { useChatTasks } from './use-chat-tasks';
import { useKeepAttached } from './use-conversation-thread';
import { useSubagentCall } from './use-subagent-call';
import { focusInTab } from './tab-focus';
import { SubagentScroller } from './SubagentScroller';
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const ignore = () => undefined;
interface Place {
  pending: ReadonlySet<string>;
  partLive: boolean;
  work: AgentWork;
}
function usePlace(
  call: SubagentCall | null,
  messages: readonly TranscriptMessage[],
  state: ChatThreadState,
  world: AgentWorld,
  /** The parent's window, when the call is a copy from outside it. */
  window: readonly TranscriptMessage[] | null,
): Place | null {
  const cache = useMemo(() => new TurnCache(), []);
  const pending = useMemo(() => pendingCalls(state), [state]);
  const turns = useMemo(
    () => chatTurns(messages, state, cache, window && call ? { window, messageId: call.messageId } : null),
    [messages, state, cache, window, call],
  );
  return useMemo(() => {
    if (call === null) return null;
    const partLive = holderLive(turns, call, pending, world);
    return { pending, partLive, work: readAgentWork(asToolPart(call.part), pending, partLive, world) };
  }, [call, turns, pending, world]);
}
function Steps({
  call,
  work,
  result,
  chatId,
  nativeAgentId,
  omitted,
}: {
  call: SubagentCall;
  work: AgentWork;
  result: string;
  chatId: string;
  nativeAgentId?: string | null;
  /** The oldest steps were left out of the copy (it is over the daemon's cap). */
  omitted: boolean;
}) {
  const steps = call.part.messages ?? [];
  const fact = subagentFact(call.part);
  const resumed = Boolean(resumedAgentId(call.part.result));
  // The tab shows every step: a card the transcript holds only the last steps of reads them from its history (#467).
  const earlier = hasEarlierSteps(call.part);
  const historical = resumed || earlier || (fact && work.outcome !== 'going');
  if (!historical && steps.length === 0) return null;
  const Content = historical ? HistoricalAgentSteps : AgentSteps;
  return (
    <>
      {omitted && !historical && (
        <p
          role="note"
          data-testid={`workspace-agent-steps-omitted-${call.part.toolCallId}`}
          className="text-xs text-muted-foreground"
        >
          Earlier steps are not shown.
        </p>
      )}
      <Content
        chatId={chatId}
        bare
        messages={steps}
        messageId={call.messageId}
        toolCallId={call.part.toolCallId}
        {...(historical
          ? // The same inputs as the card's row (`AgentRow`), so live steps join the pages on either list.
            {
              nativeAgentId,
              refreshOnOutcome: resumed || earlier,
              liveResume: resumed,
              livePreview: earlier && !resumed,
            }
          : {})}
        outcome={work.outcome}
        prompt={text((call.part.args as Record<string, unknown>)['prompt'])}
        result={result}
      />
    </>
  );
}
interface ParentScopeProps {
  chatId: string;
  state: ChatThreadState;
  world: AgentWorld;
  pending: ReadonlySet<string>;
  children: ReactNode;
}

function ParentScope({ chatId, state, world, pending, children }: ParentScopeProps) {
  const scope = useMemo(
    () => ({ rootThreadId: chatId, chatId, ancestors: [], pendingToolIds: pending }),
    [chatId, pending],
  );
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

function kindLine(call: SubagentCall | null): string {
  if (call == null) return 'Sub-agent';
  const args = call.part.args as Record<string, unknown>;
  const name = isCodexAgent(call) ? text(args['agentName']) || 'Codex agent' : text(args['subagent_type']);
  return ['Sub-agent', name, text(args['model'])].filter(Boolean).join(' · ');
}

export interface SubagentTabBodyProps {
  tabId: string;
  chatId: string;
  toolCallId: string;
  messageId?: string;
  savedNestedCall?: TranscriptToolCallPart;
  title: string;
  active: boolean;
}

export function SubagentTabBody({
  tabId,
  chatId,
  toolCallId,
  messageId,
  title,
  active,
  savedNestedCall,
}: SubagentTabBodyProps) {
  const root = useRef<HTMLDivElement>(null);
  const inTab = useCallback(() => active && focusInTab(tabId, root.current), [active, tabId]);
  useShortcutAction('chat.stop', ignore, inTab);
  const controller = useChatController(chatId, useDaemonPort());
  useKeepAttached(controller);
  useHoldConversation(chatId);
  const state = useControllerState(controller);
  const messages = useNativeThreadMessages(state);
  const { tasks: listed, live } = useChatTasks(chatId, state.backgroundTasks, active);
  // Null until the daemon has listed tasks, so the list arriving is not taken for a task moving.
  const taskKey =
    listed === null
      ? null
      : (ownTasks(listed, toolCallId) ?? []).map((task) => `${task.id}:${task.status}:${task.endedAt}`).join();
  const {
    call,
    messages: callMessages,
    detached,
    omitted,
    error,
  } = useSubagentCall({
    controller,
    state,
    messages,
    toolCallId,
    messageId,
    savedNestedCall,
    taskKey,
    active,
  });
  const historical = call ? subagentFact(call.part) : undefined;
  const resumed = resumedAgentId(call?.part.result);
  const nativeAgentId = resumed ?? (savedNestedCall ? (historical?.nativeAgentId ?? null) : historical?.nativeAgentId);
  const runs = sessionRuns(state);
  const adapterId = state.chatConfig?.adapterId;
  const world = useMemo(() => ({ runs, tasks: listed, live, adapterId }), [runs, listed, live, adapterId]);
  const place = usePlace(call, callMessages, state, world, detached ? messages : null);
  const tasks = ownTasks(listed, toolCallId);
  const agent = call && place && describeAgent({ call, state, tasks, partLive: place.partLive }, live);
  const shown = agent?.status;
  const ResultBlock =
    call && (historical?.status === 'failed' || isFailed(call) || isBackgroundLaunch(call)) ? TextBlock : ProseBlock;
  const args = (call?.part.args ?? {}) as Record<string, unknown>;
  const shownTitle = historical?.title || text(args['description']) || title;
  useTaskStops(adapterId);
  const task = agent && stoppableTask(tasks, live, adapterId);
  const { onStop, stopping } = useStop(
    shownTitle,
    task ? taskStop(adapterId, chatId, task) : undefined,
    backgroundStopKey(chatId, task),
  );
  return (
    <div
      ref={root}
      data-testid={`workspace-agent-${toolCallId}`}
      className="flex h-full min-h-0 flex-col text-foreground"
    >
      <ConversationFooter testId={`workspace-agent-footer-${toolCallId}`} title={shownTitle} kind={kindLine(call)}>
        {shown != null && <AgentStatusLabel {...shown} testId={`workspace-agent-status-${toolCallId}`} />}
        {nativeAgentId !== null && historical && place?.work.outcome !== 'going' && (
          <ConversationMenu tabId={tabId}>
            <ConversationExportButton
              label="Export sub-agent as Markdown"
              testId="workspace-agent-export"
              load={() => controller.subagentHistory.export(nativeAgentId ?? toolCallId)}
              name="sub-agent"
            />
          </ConversationMenu>
        )}
        {onStop && (
          <StopButton
            title={shownTitle}
            busy={stopping}
            onStop={onStop}
            testId={`workspace-agent-stop-${toolCallId}`}
          />
        )}
      </ConversationFooter>
      <SubagentScroller label={shownTitle}>
        {call == null || place == null ? (
          error ? (
            <FieldMessage error={error} />
          ) : (
            <StateRow state="loading" message="Loading the sub-agent…" />
          )
        ) : (
          <ParentScope chatId={chatId} state={state} world={world} pending={place.pending}>
            <ProseBlock label="Brief" testId={`workspace-agent-brief-${toolCallId}`} source={text(args['prompt'])} />
            <Steps
              chatId={chatId}
              call={call}
              work={place.work}
              result={agent?.result ?? ''}
              nativeAgentId={nativeAgentId}
              omitted={omitted}
            />
            <ResultBlock label="Result" testId={`workspace-agent-result-${toolCallId}`} source={agent?.result ?? ''} />
            {agent?.reports.map(({ source, text: report }, i) => {
              const ReportBlock = source === 'Final answer' ? ProseBlock : TextBlock;
              return (
                <ReportBlock
                  key={`${source}-${i}`}
                  label={source}
                  testId={`workspace-agent-report-${toolCallId}`}
                  source={report}
                />
              );
            })}
          </ParentScope>
        )}
      </SubagentScroller>
    </div>
  );
}
