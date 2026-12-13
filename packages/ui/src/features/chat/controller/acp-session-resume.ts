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
import type { ReplayWindowCoordinator } from './acp-replay-coordinator';

export interface ResumeSend {
  cwd: string;
  cursor: ReplayCursor | undefined;
  historyWindow: HistoryWindow | undefined;
  opts: ResumeOptions;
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
  chatId: () => string,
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
      sessionId: chatId(),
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
        const live = client.connected !== false && client.connectionGeneration === connectionGeneration;
        replay.fail(window, error, live && isClientDeadline(error));
        return undefined;
      },
    );
}

/** Membership without a subscription: no listener reads the session's frames, so no window is needed. */
export async function resumeStateOnly(client: AcpSessionClientPort, host: AcpSessionAttachmentHost): Promise<void> {
  const cwd = await host.resolveSessionCwd(client);
  await client.resume({ sessionId: host.getChatId(), cwd });
}
