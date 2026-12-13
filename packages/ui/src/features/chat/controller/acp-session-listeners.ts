/**
 * Wires one `AcpSessionClientPort`'s notification listeners for
 * `AcpSessionAttachment`. Pure wiring: while a `session/resume` is in flight
 * its window buffers the session's frames (the standard `replay_complete`
 * included), otherwise they reach the host live.
 */
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { clearsRetryStatus } from '@qlan-ro/mainframe-client-core/controller/retry-status-events';
import { chatOwns, frameForChat } from '@qlan-ro/mainframe-client-core/controller/acp-child-frames';
import type {
  AcpSessionAttachmentHost,
  AcpSessionClientPort,
} from '@qlan-ro/mainframe-client-core/controller/acp-session-attachment-types';
import type { FullReplayRetry } from './acp-full-replay';
import type { ReplayWindowCoordinator } from './acp-replay-coordinator';

/** One session update reaching the host, live or from a settling window. */
export function applyAttachedUpdate(host: AcpSessionAttachmentHost, update: SessionUpdate): void {
  // The first streamed content ends a reconnect status; the host then sees the update.
  if (clearsRetryStatus(update)) host.dispatch({ type: 'retry.cleared' });
  host.onSessionUpdate(update);
}

export interface AcpSessionListenerDeps {
  getChatId: () => string;
  host: AcpSessionAttachmentHost;
  fullReplay: FullReplayRetry;
  replay: ReplayWindowCoordinator;
  /** `AcpSessionAttachment.syncConnectionGeneration()` — called before routing a frame to this chat (re-review LOW). */
  syncConnectionGeneration: () => void;
  /** True while a resume round trip or any replay window is in flight — `_mainframe.dev/cursor` (todo #377) is ignored while this holds, so it never races a reply's own `commitReplyCursor`. */
  isResumeOrReplayPending: () => boolean;
  /** A snapshot message for this chat could not be read: aborts the open replay (its stage is discarded, its cursor never committed) and retries from the settled cursor, a bounded number of times. */
  recoverReplay: () => void;
}

/** Registers every listener this session cares about on `client` and returns their unsubscribe functions. */
export function wireAcpSessionListeners(client: AcpSessionClientPort, deps: AcpSessionListenerDeps): Array<() => void> {
  return [
    ...wireLiveListeners(client, deps),
    ...wireTranscriptListeners(client, deps),
    ...wireReplayListeners(client, deps),
  ];
}

/** The frame stream for this chat and its child sessions: session updates, and the gates they ask and withdraw. */
function wireLiveListeners(client: AcpSessionClientPort, deps: AcpSessionListenerDeps): Array<() => void> {
  const { getChatId: chatId, host, replay, syncConnectionGeneration } = deps;
  const unsubscribeTurnRows = client.onTurnRow?.((sessionId, info) => {
    if (sessionId !== chatId()) return;
    syncConnectionGeneration();
    if (!replay.bufferTurnRow(info)) host.onTurnRow(info);
  });
  const unsubscribeSnapshotStart = client.onSnapshotStart?.((sessionId) => {
    if (sessionId === chatId()) replay.markSnapshotStart();
  });
  return [
    ...(unsubscribeTurnRows ? [unsubscribeTurnRows] : []),
    ...(unsubscribeSnapshotStart ? [unsubscribeSnapshotStart] : []),
    client.onSessionUpdate((sessionId, frame) => {
      const update = frameForChat(client, chatId(), sessionId, frame);
      if (!update) return;
      // Reconcile a reconnect this attachment's own gap has not caught up to
      // yet, before this frame can land in a stale window.
      syncConnectionGeneration();
      if (replay.bufferUpdate(update)) return;
      // A `replay_complete` with no window to close carries nothing to apply.
      if (update.sessionUpdate === 'replay_complete') return;
      applyAttachedUpdate(host, update);
    }),
    client.onPermissionRequest((id, request) => {
      if (chatOwns(client, chatId(), request.sessionId)) host.onPermissionRequest(id, request);
    }),
    client.onElicitationRequest((id, request) => {
      if (chatOwns(client, chatId(), request.sessionId)) host.onElicitationRequest(id, request);
    }),
    client.onRequestCancelled((sessionId, id) => {
      if (chatOwns(client, chatId(), sessionId)) host.onRequestCancelled(id);
    }),
  ];
}

/** Notifications that change the transcript or the turn's transient status. */
function wireTranscriptListeners(client: AcpSessionClientPort, deps: AcpSessionListenerDeps): Array<() => void> {
  const { getChatId: chatId, host, fullReplay, replay } = deps;
  const unsubscribe: Array<() => void> = [
    client.onCompaction((sessionId, phase) => {
      if (sessionId !== chatId()) return;
      host.dispatch({ type: `compact.${phase}` });
    }),
    client.onTranscriptCleared((sessionId) => {
      if (sessionId !== chatId()) return;
      // The server wiped the transcript (plan-mode clear-context): drop the
      // local projection and re-replay so tool-call items drop too. The
      // cursor and accumulator go NOW, not in the deferred reattach — a
      // detach before that runs would swallow it, and a live update in the
      // meantime would re-render items the server has already dropped.
      // Only the round-trip is deferred; a replay already in flight carries
      // pre-wipe history, so its window absorbs it and publishes nothing.
      host.dispatch({ type: 'transcript.cleared' });
      host.resetSettledCursor();
      host.clearDurableCursor();
      host.resetAccumulator();
      replay.abortOpenWindows('wipe');
      fullReplay.requestWipe();
    }),
    client.onQueueState((sessionId, refs) => {
      if (sessionId !== chatId()) return;
      // Always a full snapshot (never a delta) — the reducer replaces the
      // queued set wholesale, so stale turns cannot survive a reconnect.
      host.dispatch({ type: 'queued.snapshot', refs });
    }),
    client.onResync((sessionId) => {
      if (sessionId !== chatId()) return;
      // Cache eviction, NOT a wipe (spec: distinct from transcript_cleared)
      // — re-replay without blanking the reducer's transcript first, or the
      // thread flashes empty mid-conversation. Also invalidates the durable
      // revision cursor (todo #377) — the re-replay's own reply seeds a fresh one.
      host.clearDurableCursor();
      fullReplay.requestResync();
    }),
  ];
  // Optional on the port — a client or daemon that predates the notification never calls back.
  const unsubscribeRetryStatus = client.onRetryStatus?.((sessionId, { attempt, maxAttempts }) => {
    if (sessionId === chatId()) host.dispatch({ type: 'retry.status', attempt, maxAttempts });
  });
  if (unsubscribeRetryStatus) unsubscribe.push(unsubscribeRetryStatus);
  return unsubscribe;
}

/** Replay bookkeeping; every listener here is optional on the port. */
function wireReplayListeners(client: AcpSessionClientPort, deps: AcpSessionListenerDeps): Array<() => void> {
  const { getChatId: chatId, host, isResumeOrReplayPending, recoverReplay } = deps;
  const unsubscribe: Array<() => void> = [];
  // A snapshot message that could not be read (todo #467): the incomplete
  // stage never publishes. One that named no session can only belong to a
  // chat with a resume or replay in flight; an idle chat stays untouched.
  const unsubscribeRejected = client.onSnapshotRejected?.((sessionId) => {
    if (sessionId === undefined ? isResumeOrReplayPending() : sessionId === chatId()) recoverReplay();
  });
  if (unsubscribeRejected) unsubscribe.push(unsubscribeRejected);

  // `_mainframe.dev/cursor` (todo #377) — ignored while a replay window or
  // resume is in flight, so it never races a reply's own `commitReplyCursor`
  // (the attachment's own gate; the tracker enforces epoch/revision ordering).
  const unsubscribeCursor = client.onCursor?.((sessionId, cursor) => {
    if (sessionId !== chatId()) return;
    if (isResumeOrReplayPending()) return;
    host.advanceCursorFromNotification(cursor);
  });
  if (unsubscribeCursor) unsubscribe.push(unsubscribeCursor);
  return unsubscribe;
}
