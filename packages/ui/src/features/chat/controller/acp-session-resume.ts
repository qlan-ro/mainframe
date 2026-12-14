/**
 * Sends one `session/resume` for an already-open replay window and settles
 * that window from the reply. The reply settles it inside its own frame
 * handler (`onReply`), so no later frame can slip in between; the promise
 * path settles it too, for a port that has no such hook, and is a no-op once
 * the window has left the FIFO.
 */
import type { HistoryWindow, ReplayCursor } from '@qlan-ro/mainframe-types';
import type { ReplayWindow } from '@qlan-ro/mainframe-client-core/controller/acp-replay-window';
import {
  readResumeMeta,
  type ResumeOptions,
  type ResumeReplyMeta,
} from '@qlan-ro/mainframe-client-core/controller/acp-resume-request';
import type {
  AcpSessionAttachmentHost,
  AcpSessionClientPort,
} from '@qlan-ro/mainframe-client-core/controller/acp-session-attachment-types';
import { rpcErrorCode, SESSION_NOT_FOUND } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import type { ReplayWindowCoordinator } from './acp-replay-coordinator';

export interface ResumeSend {
  cwd: string;
  cursor: ReplayCursor | undefined;
  historyWindow: HistoryWindow | undefined;
  opts: ResumeOptions;
}

type ResumeHost = Pick<AcpSessionAttachmentHost, 'getChatId' | 'onSessionNotFound'>;

/** `-32002` tells the host the session left this connection's profile, or is gone. */
function noteRefusal(host: ResumeHost, error: unknown): void {
  if (rpcErrorCode(error) === SESSION_NOT_FOUND) host.onSessionNotFound?.();
}

/** A failure the RPC layer raised itself when the deadline passed: the daemon may still be streaming the replay. */
function isClientDeadline(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return code === -32000 && typeof message === 'string' && message.includes('timed out');
}

/** Resolves with the reply's meta, or `undefined` when the request failed (the window carries the failure). */
export function sendResume(
  client: AcpSessionClientPort,
  replay: ReplayWindowCoordinator,
  window: ReplayWindow,
  send: ResumeSend,
  host: ResumeHost,
): Promise<ResumeReplyMeta | undefined> {
  const { cwd, cursor, historyWindow, opts } = send;
  const connectionGeneration = client.connectionGeneration;
  let meta: ResumeReplyMeta | undefined;
  const settle = (response: Parameters<typeof readResumeMeta>[0]) => {
    meta ??= readResumeMeta(response);
    replay.settle(window, meta, opts);
  };
  return client
    .resume({
      sessionId: host.getChatId(),
      cwd,
      ...(cursor !== undefined && { replayFrom: cursor }),
      ...(historyWindow !== undefined && { window: historyWindow }),
      ...(opts.historyRetry !== undefined && { historyRetry: opts.historyRetry }),
      onReply: settle,
    })
    .then(
      (response) => {
        settle(response);
        return meta;
      },
      (error: unknown) => {
        noteRefusal(host, error);
        const live = client.connected !== false && client.connectionGeneration === connectionGeneration;
        replay.fail(window, error, live && isClientDeadline(error));
        return undefined;
      },
    );
}

/** Membership without a subscription: no listener reads the session's frames, so no window is needed. */
export async function resumeStateOnly(client: AcpSessionClientPort, host: AcpSessionAttachmentHost): Promise<void> {
  const cwd = await host.resolveSessionCwd(client);
  await client.resume({ sessionId: host.getChatId(), cwd }).catch((error: unknown) => {
    noteRefusal(host, error);
    throw error;
  });
}
