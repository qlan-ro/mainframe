/** The conversation as turns, in the message list (virtualized, or plain rows under the scroll owner). */
import { useEffect, useMemo, useRef } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { DisclosureScope } from '@/components/ui/disclosure-state';
import { useMessageId, useMessageSelector, useThreadMessages } from '../../view-model/message-data';
import { messageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { ACTIVITY_JUMP_EVENT, type ActivityJump } from '@/features/session-panel/activity-source';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { TranscriptList } from '../../thread/TranscriptList';
import type { TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { isPlaceholder } from '@qlan-ro/mainframe-client-core/transcript/view-model/placeholder';
import { boundedMessageComponents } from '../bounded-messages';
import { MessageRenderBoundary } from '../MessageRenderBoundary';
import { CoordinatorForks } from '../CoordinatorForks';
import { AssistantMessage } from '../AssistantMessage';
import { BotRequests } from '../bot/BotRequests';
import { BotSlice } from '../bot/BotSlice';
import { useAnsweredRequests } from '../bot/answered-requests';
import { useAnswersOnly, useBotLook, useStepsViews } from '../bot/bot-look';
import { onlyInSteps } from '../bot/bot-turns';
import { AgentWorldProvider } from './agent-world';
import { ReplyPending } from './ReplyPending';
import { ContinuedOpener } from './ContinuedOpener';
import { TaskResultOpener, isDeliveredResult } from './LateResults';
import { continueOf } from '@qlan-ro/mainframe-client-core/transcript/markers/continue-message';
import { TurnProgressProvider } from './TurnProgress';
import { useTranscriptScroll } from '../../thread/transcript-scroll-context';
import { TurnSlice } from './TurnSlice';
import { useTranscriptScope } from './transcript-scope';
import { TurnProvider, useTurnSelector, type TurnContextValue } from './turn-context';
import { turnDisclosureStore } from './turn-disclosure-store';
import { useLiveChildren } from './use-live-children';
import { useTranscriptTurns } from './use-transcript-turns';
import { useTurnState } from './use-turn-state';

/** The calls whose rows stand for this message, or undefined when it is drawn itself (T1f, T1a). */
function useAbsorbed(): readonly string[] | undefined {
  const id = useMessageId();
  const calls = useTurnSelector(({ model }) => model.absorbedBy.get(id)?.join(' '), undefined);
  return useMemo(() => calls?.split(' '), [calls]);
}

function AssistantSlice() {
  const id = useMessageId();
  // The cache keeps an untouched message's slice identical, so a chunk
  // re-renders only the slice whose message moved.
  const slice = useTurnSelector(({ model }) => model.slices.get(id), undefined);
  const failed = useMessageSelector((message) => Boolean(messageMeta(message)?.errorText));
  const placeholder = useMessageSelector(isPlaceholder);
  const answersOnly = useAnswersOnly();
  if (placeholder) return <ReplyPending messageId={id} />;
  return (
    <MessageRenderBoundary>
      <DisclosureScope id={id}>
        {!slice || failed ? (
          <AssistantMessage />
        ) : answersOnly ? (
          <BotSlice slice={slice} />
        ) : (
          <TurnSlice slice={slice} />
        )}
      </DisclosureScope>
    </MessageRenderBoundary>
  );
}

/**
 * Keeps the message's place: Find jumps to it, and is sent on to the rows that
 * show it. The virtualized list can't measure a zero-height row.
 */
function Absorbed({ calls }: { calls: readonly string[] }) {
  const id = useMessageId();
  return (
    <div
      data-testid="chat-absorbed-message"
      data-message-id={id}
      data-absorbed-by={calls.join(' ')}
      aria-hidden
      className="h-px"
    />
  );
}

function UserSlice() {
  const calls = useAbsorbed();
  // A delivered result opens the turn it wakes: never drawn as the viewer's message. Its task's row, when loaded,
  // still shows what came back, and Find goes there through the absorbed message's place.
  const delivered = useMessageSelector(isDeliveredResult);
  const continued = useMessageSelector(continueOf);
  const steered = useMessageSelector((message) => messageMeta(message)?.steered === true);
  if (delivered && !steered)
    return (
      <>
        {calls && <Absorbed calls={calls} />}
        <TaskResultOpener />
      </>
    );
  if (continued) return <ContinuedOpener message={continued} />;
  return calls ? <Absorbed calls={calls} /> : <boundedMessageComponents.UserMessage />;
}
function SystemSlice() {
  const calls = useAbsorbed();
  return calls ? <Absorbed calls={calls} /> : <boundedMessageComponents.SystemMessage />;
}
const components = { UserMessage: UserSlice, AssistantMessage: AssistantSlice, SystemMessage: SystemSlice };

/** A jump opens the turn it lands in: the call's when it names one, else every turn of its message. */
function useJumps(model: TurnModel, chatId: string | undefined, answersOnly: boolean): void {
  useEffect(() => {
    const onJump = (event: Event) => {
      const { chatId: target, source } = (event as CustomEvent<ActivityJump>).detail;
      if (target !== chatId) return;
      const slice = model.slices.get(source.messageId);
      if (!slice?.work.length) return;
      if (answersOnly && target && onlyInSteps(slice, source, useAnsweredRequests.getState().texts))
        useStepsViews.getState().open(target);
      const holds = slice.work.some(({ part }) => part.type === 'tool-call' && part.toolCallId === source.toolCallId);
      if (!source.toolCallId || holds) turnDisclosureStore.set(slice.turnKey, 'open');
    };
    window.addEventListener(ACTIVITY_JUMP_EVENT, onJump);
    return () => window.removeEventListener(ACTIVITY_JUMP_EVENT, onJump);
  }, [model, chatId, answersOnly]);
}

/** A thread that waits on a request reports itself idle; its run state still says whether the agent works on. */
function useTurnRunning(): boolean {
  const running = useAuiState((s) => s.thread.isRunning);
  const runState = useChatExtrasSelector((extras) => extras?.state.runState.type);
  return running || runState === 'running' || runState === 'cancelling';
}

export function TurnTranscript() {
  const owned = useTranscriptScroll()?.owned === true;
  const messages = useThreadMessages();
  const isRunning = useTurnRunning();
  const runAfter = useChatExtrasSelector((extras) => extras?.state.run?.after);
  // The rows of the window shown: a jump window's, else the live transcript's.
  const rows = useChatExtrasSelector((extras) => extras?.state.windowTurnRows ?? extras?.state.turnRows);
  const scope = useTranscriptScope();
  const chatId = useChatExtrasSelector((extras) => extras?.state.chatId);
  const root = useRef<HTMLDivElement>(null);
  const bot = useBotLook();
  const turnScope = useMemo(() => ({ ...scope, isRunning, runAfter, rows }), [scope, isRunning, runAfter, rows]);
  // Kept per chat across switches (`use-transcript-turns.ts`): coming back reuses the turns.
  const model = useTranscriptTurns(messages, turnScope, () =>
    chatId ? chatControllerRegistry.get(chatId) : undefined,
  );
  const { children, world } = useLiveChildren(model, chatId, isRunning);
  useJumps(model, chatId, bot?.view === 'answers');
  const state = useTurnState(model, children, root);
  const value: TurnContextValue = { model, children, ...state };
  const list = <TranscriptList components={components} />;
  return (
    <TurnProvider value={value}>
      <AgentWorldProvider value={world}>
        <div ref={root} data-testid="chat-transcript" data-bot-look={bot?.view}>
          <CoordinatorForks chatId={chatId}>
            {owned ? <TurnProgressProvider>{list}</TurnProgressProvider> : list}
            {bot && <BotRequests />}
          </CoordinatorForks>
        </div>
      </AgentWorldProvider>
    </TurnProvider>
  );
}
