import { ConversationMenu } from './ConversationMenu';
import { ProseAnswer, TextAnswer } from './SubagentTextBlocks';
import { SubagentCallSteps, text } from './SubagentCallSteps';
import { ModelFact } from './ModelFact';
import { ChatSelectionToolbar } from '@/features/chat/thread/ChatSelectionToolbar';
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
import { resumedAgentId, subagentFact } from '@qlan-ro/mainframe-client-core/transcript/view-model/subagent-facts';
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
  agentTiming,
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
import { AgentBrief } from './AgentBrief';
import { OwnFiles } from './OwnFiles';
import { useAgentPageBar, useOnAgentPage } from '@/features/chat/agent-pages';
import { useChatTasks } from './use-chat-tasks';
import { useKeepAttached } from './use-conversation-thread';
import { CallState } from './SubagentCallState';
import { useSubagentCall } from './use-subagent-call';
import { focusInTab } from './tab-focus';
import { SubagentScroller } from './SubagentScroller';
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
          <OwnFiles chatId={chatId} chat={state.chatConfig}>
            {children}
          </OwnFiles>
        </OwnChatStateProvider>
      </AgentWorldProvider>
    </TranscriptScopeProvider>
  );
}

function agentFacts(call: SubagentCall | null, adapterId: string | undefined): ReactNode[] {
  const args = (call?.part.args ?? {}) as Record<string, unknown>;
  const name = call && isCodexAgent(call) ? text(args['agentName']) || 'Codex agent' : text(args['subagent_type']);
  const model = text(args['model']);
  return ['Sub-agent', name, model && <ModelFact key="model" id={model} adapterId={adapterId} />, 'read-only'];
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
  const onPage = useOnAgentPage();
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
    retry,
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
  const timing = call ? agentTiming(call, tasks) : undefined;
  const done = place?.work.outcome === 'done' && timing?.completedAt !== undefined;
  const shown = agent?.status ?? (done ? ({ status: 'completed' } as const) : null);
  const ResultAnswer =
    call && (historical?.status === 'failed' || isFailed(call) || isBackgroundLaunch(call)) ? TextAnswer : ProseAnswer;
  const args = (call?.part.args ?? {}) as Record<string, unknown>;
  const shownTitle = historical?.title || text(args['description']) || title;
  useTaskStops(adapterId);
  const task = agent && stoppableTask(tasks, live, adapterId);
  const { onStop, stopping } = useStop(
    shownTitle,
    task ? taskStop(adapterId, chatId, task) : undefined,
    backgroundStopKey(chatId, task),
  );
  const working = shown?.status === 'running';
  useAgentPageBar({ title: shownTitle, working, stop: onStop && { busy: stopping, run: onStop } });
  return (
    <div
      ref={root}
      data-testid={`workspace-agent-${toolCallId}`}
      className="flex h-full min-h-0 flex-col text-foreground"
    >
      <ConversationFooter
        testId={`workspace-agent-footer-${toolCallId}`}
        title={shownTitle}
        facts={agentFacts(call, adapterId)}
      >
        {shown != null && (
          <AgentStatusLabel {...shown} timing={timing} testId={`workspace-agent-status-${toolCallId}`} />
        )}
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
      <SubagentScroller label={shownTitle} working={working}>
        {call == null || place == null ? (
          <CallState error={error} retry={retry} toolCallId={toolCallId} />
        ) : (
          <ParentScope chatId={chatId} state={state} world={world} pending={place.pending}>
            <AgentBrief
              rowKey={toolCallId}
              testId={`workspace-agent-brief-${toolCallId}`}
              source={text(args['prompt'])}
              startedAt={call.part.timing?.startedAt ?? (tasks?.length ? timing?.startedAt : undefined)}
            />
            <SubagentCallSteps
              chatId={chatId}
              call={call}
              work={place.work}
              result={agent?.result ?? ''}
              nativeAgentId={nativeAgentId}
              omitted={omitted}
            />
            <ResultAnswer testId={`workspace-agent-result-${toolCallId}`} source={agent?.result ?? ''} />
            {agent?.reports.map(({ source, text: report }, i) => {
              const ReportAnswer = source === 'Final answer' ? ProseAnswer : TextAnswer;
              return (
                <ReportAnswer key={`${source}-${i}`} testId={`workspace-agent-report-${toolCallId}`} source={report} />
              );
            })}
          </ParentScope>
        )}
      </SubagentScroller>
      {!onPage && <ChatSelectionToolbar scopeRef={root} />}
    </div>
  );
}
