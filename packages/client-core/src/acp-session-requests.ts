/**
 * The standard session lifecycle over one negotiated connection: `session/new`,
 * `session/list`, `session/resume` and `session/close`. A refusal rejects with
 * the daemon's `RpcError` (`-32602` for a bad cwd or cursor, `-32002` for an
 * unknown or inactive session), so callers branch on `code`, never on text.
 */
import {
  CloseSessionResponseSchema,
  ListSessionsResponseSchema,
  MAINFRAME_META_NAMESPACE,
  NewSessionResponseSchema,
  ResumeSessionResponseSchema,
  type HistoryWindow,
  type ListSessionsRequest,
  type ListSessionsResponse,
  type MainframeCapabilities,
  type NewSessionRequest,
  type NewSessionResponse,
  type ReplayCursor,
  type ResumeSessionRequest,
  type ResumeSessionResponse,
  type SessionInfo,
} from '@qlan-ro/mainframe-types';
import type { RpcConnection } from './acp-rpc-connection';
import type { SessionCommandStore } from './sessions/session-commands';

type Requester = Pick<RpcConnection, 'sendRequest'>;

export interface ResumeArgs {
  sessionId: string;
  /** The session's absolute working directory on the daemon's machine. */
  cwd: string;
  /** Absent resumes state only: no history, no `replay_complete`. */
  replayFrom?: ReplayCursor;
  window?: HistoryWindow;
  historyRetry?: true | string;
  /** Runs inside the reply's own frame handler, before any later frame dispatches. */
  onReply?: (response: ResumeSessionResponse) => void;
}

/** `commands` takes the reply's list inside the reply's frame handler, before any update for the session. */
export async function newSession(
  connection: Requester,
  request: NewSessionRequest,
  commands?: SessionCommandStore,
): Promise<NewSessionResponse> {
  let parsed: NewSessionResponse | undefined;
  const raw = await connection.sendRequest('session/new', request, (result) => {
    parsed = NewSessionResponseSchema.parse(result);
    commands?.replace(parsed.sessionId, parsed.availableCommands);
  });
  return parsed ?? NewSessionResponseSchema.parse(raw);
}

export async function listSessions(
  connection: Requester,
  request: ListSessionsRequest = {},
): Promise<ListSessionsResponse> {
  return ListSessionsResponseSchema.parse(await connection.sendRequest('session/list', request));
}

/** Every page of `session/list`, following `nextCursor` until the daemon stops returning one. */
export async function listAllSessions(
  connection: Requester,
  request: Omit<ListSessionsRequest, 'cursor'> = {},
): Promise<SessionInfo[]> {
  const sessions: SessionInfo[] = [];
  let cursor: string | undefined;
  do {
    const page = await listSessions(connection, cursor === undefined ? request : { ...request, cursor });
    sessions.push(...page.sessions);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return sessions;
}

/** Stops the session's work and ends its membership on this connection; the saved session stays resumable. */
export async function closeSession(connection: Requester, sessionId: string): Promise<void> {
  CloseSessionResponseSchema.parse(await connection.sendRequest('session/close', { sessionId }));
}

function windowedReplay(capabilities: MainframeCapabilities | null): boolean {
  return (
    capabilities?.windowedHistory === true &&
    capabilities.revisionCursors === true &&
    capabilities.itemCreationMarkers === true
  );
}

export function resumeRequest(args: ResumeArgs, capabilities: MainframeCapabilities | null): ResumeSessionRequest {
  const { sessionId, cwd, replayFrom, window, historyRetry } = args;
  const request: ResumeSessionRequest = { sessionId, cwd, ...(replayFrom !== undefined && { replayFrom }) };
  const windowed = replayFrom !== undefined && windowedReplay(capabilities);
  if (windowed || historyRetry !== undefined) {
    request._meta = {
      [MAINFRAME_META_NAMESPACE]: {
        ...(windowed && { window: window ?? { containers: 40 } }),
        ...(historyRetry !== undefined && { historyRetry }),
      },
    };
  }
  return request;
}

export async function resumeSession(
  connection: Requester,
  args: ResumeArgs,
  capabilities: MainframeCapabilities | null,
  commands?: SessionCommandStore,
): Promise<ResumeSessionResponse> {
  let parsed: ResumeSessionResponse | undefined;
  const raw = await connection.sendRequest('session/resume', resumeRequest(args, capabilities), (result) => {
    parsed = ResumeSessionResponseSchema.parse(result);
    commands?.replace(args.sessionId, parsed.availableCommands);
    args.onReply?.(parsed);
  });
  return parsed ?? ResumeSessionResponseSchema.parse(raw);
}
