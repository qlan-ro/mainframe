import type { ChatStateEvent, ChatThreadState } from './chat-thread-state';
import { reduceEnvironmentEvent, type EnvironmentEvent } from './chat-environment-state';
import { reduceLocalMessageEvent, type LocalMessageEvent } from './chat-reconcile';
import { pruneQueuedPreviews } from './local-attachments';
import { runStarted } from './run-start';

type LifecycleEvent = Extract<
  ChatStateEvent,
  {
    type:
      | 'history.loading'
      | 'history.refresh.refused'
      | 'history.ready'
      | 'history.failed'
      | 'transcript.updated'
      | 'window.updated'
      | 'turns.updated'
      | 'transcript.cleared'
      | 'run.started'
      | 'run.cancelling'
      | 'run.stopped'
      | 'run.failed';
  }
>;
type InteractionEvent = Extract<
  ChatStateEvent,
  { type: 'permission.requested' | 'permission.resolved' | 'queued.snapshot' }
>;

function reduceLifecycle(state: ChatThreadState, event: LifecycleEvent): ChatThreadState {
  switch (event.type) {
    case 'history.loading':
      return { ...state, loadState: { type: 'loading' } };
    case 'history.refresh.refused':
      return { ...state, loadState: { type: 'ready' } };
    case 'history.ready':
      return state.loadState.type === 'ready' ? state : { ...state, loadState: { type: 'ready' } };
    case 'history.failed':
      return { ...state, loadState: { type: 'error', error: event.error } };
    case 'transcript.updated':
      return { ...state, messages: event.messages, turnRows: event.turnRows ?? state.turnRows };
    case 'window.updated': {
      const turnRows = event.turnRows === undefined ? state.windowTurnRows : event.turnRows;
      return state.windowMessages === event.messages && state.windowTurnRows === turnRows
        ? state
        : { ...state, windowMessages: event.messages, windowTurnRows: turnRows };
    }
    case 'turns.updated':
      return state.turnRows === event.turnRows ? state : { ...state, turnRows: event.turnRows };
    case 'transcript.cleared':
      return state.messages.length === 0 && state.retry === null && state.turnRows.size === 0
        ? state
        : { ...state, messages: [], turnRows: new Map(), run: null, retry: null };
    case 'run.started': {
      const known = state.runState.type === 'running' ? state.runState : undefined;
      // A later start frame without a time (a local send, a reconnect) keeps the known start of the same run.
      const startedAtMs = event.startedAtMs ?? known?.startedAtMs;
      // A local send changes nothing of what the turn waits on: only the daemon's next state does.
      const waiting = event.optimistic ? known?.waiting : event.waiting;
      // A retry belongs to its turn: only a start that continues a running turn keeps it.
      const retry = known ? state.retry : null;
      return {
        ...state,
        retry,
        run: runStarted(state, event),
        runState: {
          type: 'running',
          ...(startedAtMs !== undefined && { startedAtMs }),
          ...(waiting && { waiting: true as const }),
        },
      };
    }
    case 'run.cancelling': {
      const startedAtMs = state.runState.type === 'running' ? state.runState.startedAtMs : undefined;
      return {
        ...state,
        retry: null,
        runState: startedAtMs === undefined ? { type: 'cancelling' } : { type: 'cancelling', startedAtMs },
      };
    }
    case 'run.stopped':
      return { ...state, runState: { type: 'idle' }, run: null, compacting: false, retry: null };
    case 'run.failed':
      return {
        ...state,
        runState: { type: 'error', error: event.error },
        run: null,
        compacting: false,
        retry: null,
      };
  }
}
function reduceInteraction(state: ChatThreadState, event: InteractionEvent): ChatThreadState {
  switch (event.type) {
    case 'permission.requested': {
      const entry = {
        requestId: event.requestId,
        request: event.request,
        // A reconnect delivers every open request again: keep the first time it was
        // seen, or the queue would reorder under the pointer.
        askedAt: state.interactions.permissions[event.requestId]?.askedAt ?? Date.now(),
        options: event.options,
        synthesizedRequest: event.synthesizedRequest,
      };
      return {
        ...state,
        interactions: {
          ...state.interactions,
          permissions: { ...state.interactions.permissions, [event.requestId]: entry },
        },
      };
    }
    case 'permission.resolved': {
      const permissions = { ...state.interactions.permissions };
      delete permissions[event.requestId];
      return { ...state, interactions: { ...state.interactions, permissions } };
    }
    case 'queued.snapshot': {
      const queued = Object.fromEntries(event.refs.map((ref) => [ref.uuid, ref]));
      const queuedAttachmentPreviews = pruneQueuedPreviews(
        state.queuedAttachmentPreviews,
        Object.values(state.interactions.queued),
        event.refs,
      );
      return { ...state, interactions: { ...state.interactions, queued }, queuedAttachmentPreviews };
    }
  }
}
function reduceDelegated(state: ChatThreadState, event: LocalMessageEvent | EnvironmentEvent): ChatThreadState {
  switch (event.type) {
    case 'local.message.queued':
    case 'local.message.uploaded':
    case 'local.message.keyed':
    case 'local.message.inserted':
    case 'local.message.reconciled':
    case 'local.message.failed':
    case 'local.message.attachments_restored':
    case 'local.message.retrying':
    case 'local.attachments.queued':
      return reduceLocalMessageEvent(state, event);
    default:
      return reduceEnvironmentEvent(state, event);
  }
}
type RetryEvent = Extract<ChatStateEvent, { type: 'retry.status' }>;
/** Keeps `maxAttempts` off the object when the provider gave none. */
const retryOf = ({ attempt, maxAttempts }: RetryEvent): NonNullable<ChatThreadState['retry']> =>
  maxAttempts === undefined ? { attempt } : { attempt, maxAttempts };
const sameRetry = (current: ChatThreadState['retry'], next: RetryEvent): boolean =>
  current !== null && current.attempt === next.attempt && current.maxAttempts === next.maxAttempts;

/** Compaction and reconnect state: transient flags of the running turn. */
function reduceTransient(
  state: ChatThreadState,
  event: Extract<
    ChatStateEvent,
    { type: 'compact.started' | 'compact.reset' | 'compact.done' | 'retry.status' | 'retry.cleared' }
  >,
): ChatThreadState {
  switch (event.type) {
    case 'compact.started':
      return state.compacting ? state : { ...state, compacting: true };
    case 'compact.reset':
      return state.compacting ? { ...state, compacting: false } : state;
    case 'compact.done':
      return { ...state, compacting: false, compactionCount: state.compactionCount + 1 };
    case 'retry.status':
      return sameRetry(state.retry, event) ? state : { ...state, retry: retryOf(event) };
    case 'retry.cleared':
      return state.retry === null ? state : { ...state, retry: null };
  }
}

export function reduceChatThreadState(state: ChatThreadState, event: ChatStateEvent): ChatThreadState {
  switch (event.type) {
    case 'history.window':
      return { ...state, historyWindow: event.history };
    case 'history.loading':
    case 'history.refresh.refused':
    case 'history.ready':
    case 'history.failed':
    case 'transcript.updated':
    case 'window.updated':
    case 'turns.updated':
    case 'transcript.cleared':
    case 'run.started':
    case 'run.cancelling':
    case 'run.stopped':
    case 'run.failed':
      return reduceLifecycle(state, event);
    case 'permission.requested':
    case 'permission.resolved':
    case 'queued.snapshot':
      return reduceInteraction(state, event);
    case 'capabilities.updated':
      return state.authoritativeItemStreaming === event.authoritativeItemStreaming
        ? state
        : { ...state, authoritativeItemStreaming: event.authoritativeItemStreaming };
    case 'chat.id.adopted':
      return state.chatId === event.chatId ? state : { ...state, chatId: event.chatId };
    case 'plans.updated': {
      // Every replay reports its plans; an unchanged set must not move `extras`.
      const same = state.plans.length === event.plans.length && state.plans.every((plan, i) => plan === event.plans[i]);
      return same ? state : { ...state, plans: event.plans };
    }
    case 'context.usage': {
      // The adapter repeats unchanged totals; a fresh slice would move `extras`
      // and re-render every consumer for nothing.
      const prev = state.contextUsage;
      if (
        prev != null &&
        prev.percentage === event.percentage &&
        prev.totalTokens === event.totalTokens &&
        prev.maxTokens === event.maxTokens
      )
        return state;
      return {
        ...state,
        contextUsage: { percentage: event.percentage, totalTokens: event.totalTokens, maxTokens: event.maxTokens },
      };
    }
    case 'compact.started':
    case 'compact.reset':
    case 'compact.done':
    case 'retry.status':
    case 'retry.cleared':
      return reduceTransient(state, event);
    default:
      return reduceDelegated(state, event);
  }
}
