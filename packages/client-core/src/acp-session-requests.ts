/**
 * The standard session lifecycle over one negotiated connection: `session/new`,
 * `session/list`, `session/resume`, `session/close`, `session/set_title` and
 * `session/delete`. A refusal rejects with the daemon's `RpcError` (`-32602`
 * for a bad cwd, cursor or title, `-32002` for an unknown or inactive
 * session), so callers branch on `code`, never on text. Close and delete count
 * a `-32002` as done, as the protocol asks.
 */
import {
  CloseSessionResponseSchema,
  DeleteSessionResponseSchema,
  ListSessionsResponseSchema,
  MAINFRAME_META_NAMESPACE,
  NewSessionResponseSchema,
  ResumeSessionResponseSchema,
  SetSessionTitleResponseSchema,
  type DeleteSessionRequest,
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
  type SetSessionTitleRequest,
} from '@qlan-ro/mainframe-types';
import type { SessionMethods } from './acp-capability-state';
import type { RpcConnection } from './acp-rpc-connection';
import { isSessionNotFound } from './sessions/session-config';
import { forgetSessionLists, installSessionLists, type SessionLists } from './sessions/session-list-store';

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

/** `lists` take the reply's lists, replacing any they held, before any update for the session. */
export async function newSession(
  connection: Requester,
  request: NewSessionRequest,
  lists?: SessionLists,
): Promise<NewSessionResponse> {
  let parsed: NewSessionResponse | undefined;
  const raw = await connection.sendRequest('session/new', request, (result) => {
    parsed = NewSessionResponseSchema.parse(result);
    installSessionLists(lists, parsed.sessionId, parsed);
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

/**
 * Stops the session's work and ends its membership on this connection; the saved session stays
 * resumable. A session the daemon does not know, or that is not active here, counts as closed.
 */
export async function closeSession(connection: Requester, sessionId: string, lists?: SessionLists): Promise<void> {
  await settleUnlessUnknown(connection.sendRequest('session/close', { sessionId }), CloseSessionResponseSchema.parse);
  forgetSessionLists(lists, sessionId);
}

/** Parses the reply; a `-32002` resolves as if the session were already gone, and any other refusal rejects. */
async function settleUnlessUnknown(reply: Promise<unknown>, parse: (result: unknown) => unknown): Promise<void> {
  try {
    parse(await reply);
  } catch (error) {
    if (!isSessionNotFound(error)) throw error;
  }
}

function requireAdvertised(methods: SessionMethods, name: keyof SessionMethods, method: string): void {
  if (!methods[name]) throw new Error(`[acp-client] the daemon does not advertise ${method}`);
}

/** Renames any session of this profile, active here or not. Resolves to the title the daemon stored. */
export async function setSessionTitle(
  connection: Requester,
  methods: SessionMethods,
  request: SetSessionTitleRequest,
): Promise<string> {
  requireAdvertised(methods, 'title', 'session/set_title');
  return SetSessionTitleResponseSchema.parse(await connection.sendRequest('session/set_title', request)).title;
}

/** Deletes the session on every connection. A session the daemon does not know counts as deleted. */
export async function deleteSession(
  connection: Requester,
  methods: SessionMethods,
  request: DeleteSessionRequest,
  lists?: SessionLists,
): Promise<void> {
  requireAdvertised(methods, 'delete', 'session/delete');
  await settleUnlessUnknown(connection.sendRequest('session/delete', request), DeleteSessionResponseSchema.parse);
  forgetSessionLists(lists, request.sessionId);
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
  lists?: SessionLists,
): Promise<ResumeSessionResponse> {
  let parsed: ResumeSessionResponse | undefined;
  const raw = await connection.sendRequest('session/resume', resumeRequest(args, capabilities), (result) => {
    parsed = ResumeSessionResponseSchema.parse(result);
    installSessionLists(lists, args.sessionId, parsed);
    args.onReply?.(parsed);
  });
  return parsed ?? ResumeSessionResponseSchema.parse(raw);
}
