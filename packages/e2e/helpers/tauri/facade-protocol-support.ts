/**
 * Shared request builders and session helpers for the raw-socket facade specs.
 * A connection is a plain ACP client unless a spec names Mainframe opt-ins,
 * which ride `capabilities._meta["_mainframe.dev"]` on `initialize`. A
 * session is active on a connection only after that connection's
 * `session/new` or `session/resume`, and both must name the session's real
 * working directory.
 */
import { expect } from '@playwright/test';
import { openSocket, sendJson, replyTo } from './raw-ws-client.js';

export const PROFILE = 'mock-cli';
const MAINFRAME_NS = '_mainframe.dev';

/** `replayFrom` for a full replay. */
export const START = { type: 'start' } as const;

/** `replayFrom` resuming after one item: a Mainframe cursor, so `_`-prefixed. */
export function itemCursor(itemId: string) {
  return { type: '_mainframe.dev/item', itemId };
}

/** Mainframe extensions a connection opts into; each defaults to off. */
export type OptIns = Partial<
  Record<
    | 'heartbeat'
    | 'queuedPrompts'
    | 'retryMarkers'
    | 'resync'
    | 'transcriptCleared'
    | 'revisionCursors'
    | 'windowedHistory'
    | 'replayResultPreviews'
    | 'compressedReplay',
    boolean
  >
>;

/** The `_meta["_mainframe.dev"]` keys these specs read off a `session/update`. */
export interface MainframeItemMeta {
  attempt?: number;
  reason?: string;
  created?: boolean;
  streaming?: boolean;
  containerId?: string;
}

export interface SessionUpdateFrame {
  method?: string;
  id?: unknown;
  params?: {
    sessionId?: string;
    update?: {
      sessionUpdate?: string;
      messageId?: string;
      toolCallId?: string;
      title?: string;
      state?: string;
      content?: unknown;
      rawInput?: unknown;
      _meta?: Record<string, MainframeItemMeta> | null;
    };
  };
}

/** `_meta["_mainframe.dev"]` of a `session/update`, or undefined when the frame carries none. */
export function mainframeMeta(frame: SessionUpdateFrame): MainframeItemMeta | undefined {
  return frame.params?.update?._meta?.[MAINFRAME_NS];
}

export function initializeRequest(id: number, optIns: OptIns = {}) {
  const capabilities = Object.keys(optIns).length > 0 ? { capabilities: { _meta: { [MAINFRAME_NS]: optIns } } } : {};
  return {
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: { protocolVersion: 2, info: { name: 'mainframe-e2e', version: '0.0.0' }, ...capabilities },
  };
}

/** `meta` holds `session/new`'s `_meta["_mainframe.dev"]` setup keys, such as `permissionMode`. */
export function newSessionRequest(id: number, cwd: string, meta?: Record<string, unknown>) {
  const extension = meta ? { _meta: { [MAINFRAME_NS]: meta } } : {};
  return { jsonrpc: '2.0', id, method: 'session/new', params: { cwd, mcpServers: [], ...extension } };
}

export function promptRequest(id: number, sessionId: string, text: string) {
  return {
    jsonrpc: '2.0',
    id,
    method: 'session/prompt',
    params: { sessionId, prompt: [{ type: 'text', text }] },
  };
}

/** Without `replayFrom` the session resumes state only, with no history. */
export function resumeRequest(id: number, sessionId: string, cwd: string, replayFrom?: unknown) {
  return {
    jsonrpc: '2.0',
    id,
    method: 'session/resume',
    params: { sessionId, cwd, mcpServers: [], ...(replayFrom !== undefined ? { replayFrom } : {}) },
  };
}

export function updates(frames: unknown[]): SessionUpdateFrame[] {
  return (frames as SessionUpdateFrame[]).filter((f) => f.method === 'session/update');
}

export function itemId(frame: SessionUpdateFrame): string | undefined {
  return frame.params?.update?.messageId ?? frame.params?.update?.toolCallId;
}

export function itemIds(frames: SessionUpdateFrame[]): Set<string> {
  return new Set(frames.map(itemId).filter((id): id is string => id !== undefined));
}

/** The prompt reply's `messageId`: the id of the `user_message` its insertion created. */
export function insertedMessageId(reply: Record<string, unknown> | undefined): string | undefined {
  return (reply?.['result'] as { messageId?: string } | undefined)?.messageId;
}

/** Opens `/acp/{profile}` and completes the handshake with request id 1. */
export async function connectAndInitialize(optIns: OptIns = {}): Promise<WebSocket> {
  const ws = await openSocket(`/acp/${PROFILE}`);
  sendJson(ws, initializeRequest(1, optIns));
  await expectResult(replyTo(ws, 1), 'initialize');
  return ws;
}

/**
 * A connection with a new session in `cwd` active on it, using request ids 1
 * and 2. `cwd` must be a registered project's root.
 */
export async function openSession(
  cwd: string,
  optIns: OptIns = {},
  meta?: Record<string, unknown>,
): Promise<{ ws: WebSocket; sessionId: string }> {
  const ws = await connectAndInitialize(optIns);
  sendJson(ws, newSessionRequest(2, cwd, meta));
  const result = (await expectResult(replyTo(ws, 2), 'session/new')) as { sessionId?: string };
  if (!result.sessionId) throw new Error(`session/new returned no sessionId: ${JSON.stringify(result)}`);
  return { ws, sessionId: result.sessionId };
}

/** Makes `sessionId` active on `ws` with a state-only `session/resume` under request id `id`. */
export async function activateSession(ws: WebSocket, id: number, sessionId: string, cwd: string): Promise<void> {
  const reply = replyTo(ws, id);
  sendJson(ws, resumeRequest(id, sessionId, cwd));
  await expectResult(reply, 'session/resume');
}

/** Mainframe capabilities from an `initialize` reply's `capabilities._meta`. */
export function mainframeCapabilities(reply: Record<string, unknown>): Record<string, unknown> | undefined {
  const result = reply['result'] as { capabilities?: { _meta?: Record<string, Record<string, unknown>> } } | undefined;
  return result?.capabilities?._meta?.[MAINFRAME_NS];
}

function isReply(frame: { id?: unknown; method?: string }, id: number): boolean {
  return frame.id === id && frame.method === undefined;
}

/**
 * Asserts a replaying `session/resume` closed in order: exactly one standard
 * `replay_complete` for `sessionId`, then nothing for that session but its
 * `state_update`, then reply `replyId`. Returns the marker's index.
 */
export function expectReplayComplete(frames: unknown[], sessionId: string, replyId: number): number {
  const list = frames as SessionUpdateFrame[];
  const replyIndex = list.findIndex((f) => isReply(f, replyId));
  expect(replyIndex, `the resume reply (id ${replyId}) must arrive`).toBeGreaterThanOrEqual(0);
  expect((list[replyIndex] as { error?: unknown }).error, 'the resume must succeed').toBeUndefined();

  const markers = list
    .map((f, index) => ({ f, index }))
    .filter(({ f }) => f.params?.sessionId === sessionId && f.params?.update?.sessionUpdate === 'replay_complete');
  expect(markers, 'exactly one replay_complete per replaying resume').toHaveLength(1);
  const markerIndex = markers[0]!.index;
  expect(markerIndex, 'replay_complete precedes the reply').toBeLessThan(replyIndex);

  const between = list
    .slice(markerIndex + 1, replyIndex)
    .filter((f) => f.params?.sessionId === sessionId)
    .map((f) => f.params?.update?.sessionUpdate ?? f.method);
  expect(between, 'only the state snapshot sits between replay_complete and the reply').toEqual(['state_update']);
  return markerIndex;
}

/** The first `queue_state` for `sessionId` after reply `replyId`, which a queuedPrompts resume always sends. */
export function queueStateAfterReply(frames: unknown[], sessionId: string, replyId: number) {
  const list = frames as { id?: unknown; method?: string; params?: { sessionId?: string; refs?: unknown[] } }[];
  const replyIndex = list.findIndex((f) => isReply(f, replyId));
  return list
    .slice(replyIndex + 1)
    .find((f) => f.method === '_mainframe.dev/queue_state' && f.params?.sessionId === sessionId);
}

async function expectResult(reply: Promise<Record<string, unknown>>, method: string): Promise<unknown> {
  const frame = await reply;
  if (frame['error'] !== undefined) throw new Error(`${method} failed: ${JSON.stringify(frame['error'])}`);
  return frame['result'];
}
