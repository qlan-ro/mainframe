import type { HistoryLoadState } from './acp-history';
/**
 * Pure state shape + reducer for a single chat thread.
 *
 * Mirrors react-opencode's `openCodeThreadState.ts`, adapted to the two
 * planes the controller composes (desktop-cutover pass):
 *  - messages — the CONVERTED transcript, dispatched whole by the ACP
 *    session plane (`transcript.updated`) each time the item accumulator
 *    changes; the reducer never sees raw wire frames
 *  - loadState — facade attach status
 *  - runState — facade `state_update` frames + legacy chat.updated
 *    isRunning (both derive from the same ChatManager truth) + the
 *    optimistic send
 *  - interactions.permissions — facade `session/request_permission`,
 *    `elicitation/create` and their `$/cancel_request`, still keyed by
 *    `ControlRequest.requestId`
 *  - interactions.queued — facade `_mainframe.dev/queue_state` snapshots
 *    (full replacements, live and post-resume)
 *  - pendingUserMessages — optimistic send, until its prompt's outcome (the
 *    `local.message.*` sub-reducer lives in `chat-reconcile.ts`)
 *  - the environment slice (chat config, background tasks, workflow runs,
 *    worktree offers) — side-band `/` WS events, reduced in
 *    `chat-environment-state.ts`
 */
import type { TranscriptMessageLike } from '../transcript/view-model/transcript-message';
import type {
  ControlRequest,
  PermissionOption,
  PlanContent,
  PromptSendMeta,
  QueuedMessageRef,
} from '@qlan-ro/mainframe-types';
import { createEnvironmentSlice, type ChatEnvironmentSlice, type EnvironmentEvent } from './chat-environment-state';
import type { LocalMessageEvent } from './chat-reconcile';
import type { LocalAttachmentPreview } from './local-attachments';
import type { RunInProgress, RunStart } from './run-start';
import type { TurnRows } from './turn-row-book';

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

export interface PendingUserMessage {
  clientId: string;
  chatId: string;
  text: string;
  createdAt: number;
  status: 'pending' | 'failed';
  error?: unknown;
  stage?: 'upload' | 'send';
  attachmentsRestored?: boolean;
  retainAttachmentsForRetry?: true;
  /** The send metadata a retry must re-carry. */
  sendMeta?: PromptSendMeta;
  /** The `session/prompt` idempotency key: a Retry sends the same message under it, so the daemon inserts it once. */
  idempotencyKey?: string;
  /** The id the daemon gives the message this key sends: its steered queue row or transcript message is this send. */
  messageId?: string;
  /** Sent behind a running turn: it becomes a queue row, so it never shows as a sent bubble first. */
  queueing?: boolean;
  /** Its uploaded attachments: every attempt carries these ids, a Retry included, so the prompt stays the same. */
  attachmentIds?: readonly string[];
  /** A written attempt got no answer that rules out the agent having it: the message may be in already. */
  deliveryUnknown?: true;
  /** Its prompt was answered as inserted; the transcript does not show the message yet. */
  inserted?: true;
  /** The composer's attachment bytes, previewed while the send is in flight. */
  attachments?: LocalAttachmentPreview[];
  /** A draft's first message: its copy in `unsent-store.ts`. */
  unsentId?: string;
}

export interface ChatPermissionEntry {
  requestId: string;
  request: ControlRequest;
  askedAt: number;
  /**
   * The adapter-supplied, ordered option list off the wire `RequestPermissionRequest`
   * (spec decision 12) — the gate renders exactly this set/order/labels and must not
   * infer an option's effect from its id or label, only from `kind`.
   */
  options: PermissionOption[];
  /**
   * `true` when the daemon's `_meta.controlRequest` was absent/unparseable and
   * `request` is the client's own stand-in (spec decision 27) — `ChatGateMount`
   * routes these to the generic `PermissionGate` regardless of `toolName`,
   * since a synthesized request never carries real `input` for the rich
   * Plan/AskUserQuestion cards to read.
   */
  synthesizedRequest?: boolean;
}

export type LoadState = { type: 'idle' } | { type: 'loading' } | { type: 'ready' } | { type: 'error'; error: unknown };

/**
 * `startedAtMs` is the daemon's start of the current turn, when it reports one (survives reload and reopen).
 * `waiting`: the turn itself waits on the user; a gate of background work leaves it running.
 */
export type RunState =
  | { type: 'idle' }
  | { type: 'running'; startedAtMs?: number; waiting?: true }
  | { type: 'cancelling'; startedAtMs?: number }
  | { type: 'error'; error: unknown };

export interface ChatThreadState extends ChatEnvironmentSlice {
  /**
   * The network id for this chat — starts as the `__LOCALID_*` placeholder for a
   * thread created this session, then flips to the daemon id via `chat.id.adopted`
   * once `ChatThreadController.setRemoteId` resolves. Every `extras.state.chatId`
   * reader (composer tuning PATCHes, the diff-expand fetch, the `@`-file search
   * scope) depends on this flip to stop targeting a dead local id after adopt.
   */
  readonly historyWindow: HistoryLoadState;
  readonly chatId: string;
  readonly authoritativeItemStreaming: boolean;
  readonly loadState: LoadState;
  readonly runState: RunState;
  /** Forgotten when the session goes idle: nothing is kept of how a run ended. */
  readonly run: RunInProgress | null;
  /** The converted live transcript: what export, the session panel, gates and sub-agent tabs read. */
  readonly messages: readonly TranscriptMessageLike[];
  /**
   * While the reader is in a window around a jump target (`history_around`), that window. Only the
   * main transcript list shows it (the runtime it feeds projects it); everything else reads
   * `messages`, which keeps taking every live update.
   */
  readonly windowMessages: readonly TranscriptMessageLike[] | null;
  /** What the daemon says of each turn `messages` holds (todo #467): its state, and the facts and cuts of a turn a window cut. */
  readonly turnRows: TurnRows;
  /** The same for `windowMessages`, while a window around a target shows. */
  readonly windowTurnRows: TurnRows | null;
  readonly interactions: {
    readonly permissions: Readonly<Record<string, ChatPermissionEntry>>;
    readonly queued: Readonly<Record<string, QueuedMessageRef>>;
  };
  readonly pendingUserMessages: Readonly<Record<string, PendingUserMessage>>;
  /**
   * Local previews of this client's queued sends, keyed by daemon attachment
   * id — a queue ref carries ids only, so its thumbnails come from here until
   * the dequeued turn arrives with the daemon's own copy.
   */
  readonly queuedAttachmentPreviews: Readonly<Record<string, LocalAttachmentPreview>>;
  /**
   * CLI-reported context-window usage (facade `usage_update`). Null until
   * the first report; the session bar falls back to a token estimate from
   * chatConfig when null.
   */
  readonly contextUsage: { percentage: number; totalTokens: number; maxTokens: number } | null;
  /** A status reset, a transcript boundary or the end of the turn clears this indicator. */
  readonly compacting: boolean;
  readonly compactionCount: number;
  /** A provider call is being retried (`_mainframe.dev/retry_status`) — transient, scoped to the running turn. `maxAttempts` is absent when the provider gave none. */
  readonly retry: { readonly attempt: number; readonly maxAttempts?: number } | null;
  /** The session's plans (`plan_update`/`plan_removed`), one per `planId`. Presentation only: no plan answers a gate. */
  readonly plans: readonly PlanContent[];
}

// ---------------------------------------------------------------------------
// Events (internal reducer events, distinct from DaemonEvents)
// ---------------------------------------------------------------------------

export type ChatStateEvent =
  | { type: 'capabilities.updated'; authoritativeItemStreaming: boolean }
  | { type: 'history.window'; history: HistoryLoadState }
  | { type: 'history.loading' }
  | { type: 'history.refresh.refused' }
  | { type: 'history.ready' }
  | { type: 'history.failed'; error: unknown }
  | { type: 'transcript.updated'; messages: readonly TranscriptMessageLike[]; turnRows?: TurnRows }
  | { type: 'window.updated'; messages: readonly TranscriptMessageLike[] | null; turnRows?: TurnRows | null }
  | { type: 'turns.updated'; turnRows: TurnRows }
  | { type: 'transcript.cleared' }
  | ({ type: 'run.started' } & RunStart)
  | { type: 'run.cancelling' }
  | { type: 'run.stopped' }
  | { type: 'run.failed'; error: unknown }
  | {
      type: 'permission.requested';
      requestId: string;
      request: ControlRequest;
      options: PermissionOption[];
      synthesizedRequest?: boolean;
    }
  | { type: 'permission.resolved'; requestId: string }
  | { type: 'queued.snapshot'; refs: QueuedMessageRef[] }
  | { type: 'chat.id.adopted'; chatId: string }
  | { type: 'context.usage'; percentage: number; totalTokens: number; maxTokens: number }
  | { type: 'compact.started' }
  | { type: 'compact.reset' }
  | { type: 'compact.done' }
  | { type: 'retry.status'; attempt: number; maxAttempts?: number }
  | { type: 'retry.cleared' }
  | { type: 'plans.updated'; plans: readonly PlanContent[] }
  | LocalMessageEvent
  | EnvironmentEvent;

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createChatThreadState(chatId: string): ChatThreadState {
  return {
    chatId,
    historyWindow: { hasMore: false, loading: false },
    authoritativeItemStreaming: false,
    loadState: { type: 'idle' },
    runState: { type: 'idle' },
    run: null,
    messages: [],
    windowMessages: null,
    turnRows: new Map(),
    windowTurnRows: null,
    interactions: {
      permissions: {} as Readonly<Record<string, ChatPermissionEntry>>,
      queued: {} as Readonly<Record<string, QueuedMessageRef>>,
    },
    pendingUserMessages: {} as Readonly<Record<string, PendingUserMessage>>,
    queuedAttachmentPreviews: {},
    contextUsage: null,
    compacting: false,
    compactionCount: 0,
    retry: null,
    plans: [],
    ...createEnvironmentSlice(),
  };
}

export { reduceChatThreadState } from './chat-thread-reducer';
