/**
 * Connection helpers for the facade-client suites. Not a `*.test.ts`, so
 * vitest's include glob never collects it as a suite.
 */
import { zlibSync, strToU8 } from 'fflate';
import type { InitializeResponse } from '@qlan-ro/mainframe-types';
import { AcpFacadeClient, type AcpFacadeClientDeps } from '../facade-client';
import { FakeSocket, flush, initializeResult } from './fake-socket';

export interface Harness {
  client: AcpFacadeClient;
  sockets: FakeSocket[];
  url: () => string;
}

export function harness(overrides: Partial<AcpFacadeClientDeps> = {}): Harness {
  const sockets: FakeSocket[] = [];
  let dialed = '';
  const client = new AcpFacadeClient('claude', {
    resolveUrl: async () => 'ws://test/acp/claude?token=tok',
    createSocket: (url) => {
      dialed = url;
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    ...overrides,
  });
  return { client, sockets, url: () => dialed };
}

/** Walks one socket through open + `initialize`, answering with `result`. */
export async function completeHandshake(socket: FakeSocket, result = initializeResult()): Promise<void> {
  socket.open();
  await flush();
  socket.receive({ jsonrpc: '2.0', id: socket.sentId(0), result });
  await flush();
}

export async function connected(
  overrides: Partial<AcpFacadeClientDeps> = {},
): Promise<Harness & { socket: FakeSocket; response: InitializeResponse }> {
  const h = harness(overrides);
  const pending = h.client.ensureConnected();
  await flush();
  await completeHandshake(h.sockets[0]!);
  const response = await pending;
  return { ...h, socket: h.sockets[0]!, response };
}

export async function replayConnected(replayComplete = true, extra: Record<string, unknown> = {}) {
  const h = harness();
  const pending = h.client.ensureConnected();
  await flush();
  await completeHandshake(
    h.sockets[0]!,
    initializeResult({
      _meta: { '_mainframe.dev': { replayComplete, itemCreationMarkers: true, ...extra } },
    }),
  );
  await pending;
  return { ...h, socket: h.sockets[0]! };
}

export function replyResume(socket: FakeSocket, index = 1): void {
  socket.receive({
    jsonrpc: '2.0',
    id: socket.sentId(index),
    result: {
      _meta: { '_mainframe.dev': { itemCount: 1, fullReplay: true } },
    },
  });
}

export function update(socket: FakeSocket, sessionId = 'chat', text = 'replay'): void {
  socket.receive({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId,
      update: { sessionUpdate: 'agent_message', messageId: 'msg', content: [{ type: 'text', text }] },
    },
  });
}

export function marker(socket: FakeSocket, sessionId = 'chat', aborted?: unknown): void {
  socket.receive({
    jsonrpc: '2.0',
    method: '_mainframe.dev/replay_complete',
    params: {
      sessionId,
      ...(aborted === undefined ? {} : { aborted }),
    },
  });
}

/** Standard base64 of a zlib-deflated JSON array — the `deflate+base64` replay batch encoding. */
export function encodeBatch(updates: unknown): string {
  const bytes = zlibSync(strToU8(JSON.stringify(updates)));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function replayBatch(
  socket: FakeSocket,
  updates: unknown[],
  overrides: { sessionId?: string; encoding?: string; count?: number; data?: string } = {},
): void {
  socket.receive({
    jsonrpc: '2.0',
    method: '_mainframe.dev/replay_batch',
    params: {
      sessionId: 'chat',
      encoding: 'deflate+base64',
      count: updates.length,
      data: encodeBatch(updates),
      ...overrides,
    },
  });
}
