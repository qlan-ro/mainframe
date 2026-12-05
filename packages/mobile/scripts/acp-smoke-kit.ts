import { expect } from 'vitest';
import type { DisplayMessage, InitializeResponse } from '@qlan-ro/mainframe-types';
import { AcpFacadeClient } from '../lib/acp/facade-client';
import { ChatSession, type ChatSessionSink } from '../lib/acp/session';
import type { TranscriptPublication } from '../lib/acp/session-types';
import { pickOptionId, type PendingGate } from '../lib/acp/gate';

export const BASE = process.env.ACP_SMOKE_URL;
export const PROFILE = process.env.ACP_SMOKE_PROFILE ?? 'mock-cli';

function requireIsolation(): void {
  const url = new URL(BASE!);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !url.port || url.port === '31415') {
    throw new Error('ACP smoke requires an isolated loopback endpoint on a non-production port');
  }
  for (const key of ['ACP_SMOKE_REPO', 'ACP_SMOKE_RUNTIME_ID', 'ACP_SMOKE_EXPECT_VERSION']) {
    if (!process.env[key]) throw new Error(`${key} is required for a live run`);
  }
}

export async function api<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  return ((await response.json()) as { data: T }).data;
}

async function projectFor(path: string): Promise<{ id: string }> {
  const existing = (await api<Array<{ id: string; path: string }>>('/api/projects')).find((p) => p.path === path);
  return existing ?? api<{ id: string }>('/api/projects', { path });
}

export function waitFor(check: () => boolean, label: string, timeoutMs = 15_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (check()) return resolve();
      if (Date.now() - started > timeoutMs) return reject(new Error(`timed out waiting for ${label}`));
      setTimeout(tick, 50);
    };
    tick();
  });
}

export class RecordingSink implements ChatSessionSink {
  messages: DisplayMessage[] = [];
  runStates: string[] = [];
  gate: PendingGate | null = null;
  gates: PendingGate[] = [];
  replays = 0;
  publications: TranscriptPublication[] = [];
  setMessages(messages: DisplayMessage[]): void {
    this.messages = messages;
  }
  setRunState(state: 'running' | 'idle'): void {
    this.runStates.push(state);
  }
  setGate(gate: PendingGate | null): void {
    this.gate = gate;
    if (gate) this.gates.push(gate);
  }
  replayComplete(): void {
    this.replays += 1;
  }
  setHistory(): void {}
  publishTranscript(publication: TranscriptPublication): void {
    this.publications.push(publication);
    this.messages = publication.messages;
    if (publication.runState) this.setRunState(publication.runState);
    if (publication.historyLoaded) this.replayComplete();
  }
}

export function assertIdentity(client: AcpFacadeClient, init: InitializeResponse): void {
  expect(init.protocolVersion).toBe(2);
  expect(init.info.name).toBe('mainframe-daemon');
  expect(init.info.version).toBe(process.env.ACP_SMOKE_EXPECT_VERSION);
  for (const [field, variable] of [
    ['itemCreationMarkers', 'ACP_SMOKE_EXPECT_CREATION'],
    ['replayComplete', 'ACP_SMOKE_EXPECT_REPLAY'],
  ] as const) {
    const expected = process.env[variable];
    if (!['true', 'false', 'absent'].includes(expected ?? ''))
      throw new Error(`${variable} must be true, false or absent`);
    expect(client.mainframeCapabilities?.[field]).toBe(expected === 'absent' ? undefined : expected === 'true');
  }
  console.info(
    JSON.stringify({
      runtimeId: process.env.ACP_SMOKE_RUNTIME_ID,
      endpoint: new URL(BASE!).origin,
      profile: PROFILE,
      info: init.info,
      capabilities: client.mainframeCapabilities,
    }),
  );
}

export async function smokeSession() {
  requireIsolation();
  const project = await projectFor(process.env.ACP_SMOKE_REPO!);
  const chat = await api<{ id: string }>('/api/chats', { projectId: project.id, adapterId: PROFILE });
  const client = new AcpFacadeClient(PROFILE, {
    resolveUrl: async () => `${BASE!.replace(/^http/, 'ws')}/acp/${PROFILE}`,
    createSocket: (url) => new WebSocket(url) as never,
  });
  const sink = new RecordingSink();
  const session = new ChatSession(chat.id, sink);
  const close = () => {
    session.detach();
    client.disconnect();
  };
  try {
    assertIdentity(client, await client.ensureConnected());
    await api(`/api/chats/${chat.id}/resume`, {});
    await session.attach(client);
    await waitFor(() => sink.replays === 1, 'initial replay');
    return { chat, client, sink, session, close };
  } catch (error) {
    close();
    throw error;
  }
}

export type SmokeSession = Awaited<ReturnType<typeof smokeSession>>;

export function answerGate(smoke: SmokeSession, clearContext = false): void {
  const gate = smoke.sink.gate!;
  smoke.session.answerGate(
    {
      requestId: gate.request.requestId,
      toolUseId: gate.request.toolUseId,
      toolName: gate.request.toolName,
      behavior: 'allow',
      updatedInput: gate.request.input,
      ...(clearContext ? { clearContext: true, executionMode: 'default' as const } : {}),
    },
    pickOptionId(gate.options, 'allow'),
  );
  expect(smoke.sink.gate).toBeNull();
}

export async function reconnectAndWake(smoke: SmokeSession): Promise<void> {
  const ids = smoke.sink.messages.map((message) => message.id);
  let completed = smoke.sink.replays;
  await smoke.session.attach(smoke.client);
  await waitFor(() => smoke.sink.replays > completed, 'cursor resume');
  expect(smoke.sink.messages.map((message) => message.id)).toEqual(ids);
  completed = smoke.sink.replays;
  assertIdentity(smoke.client, await smoke.client.connect());
  await smoke.session.attach(smoke.client);
  await waitFor(() => smoke.sink.replays > completed, 'reconnect replay');
  expect(smoke.sink.messages.map((message) => message.id)).toEqual(ids);
  completed = smoke.sink.replays;
  const generation = smoke.client.connectionGeneration;
  smoke.client.wake();
  await new Promise<void>((resolve) => setTimeout(resolve, 100));
  expect(smoke.client.connectionGeneration).toBe(generation);
  expect(smoke.sink.replays).toBe(completed);
  smoke.client.disconnect();
  smoke.client.wake();
  await waitFor(() => smoke.sink.replays > completed, 'disconnected foreground wake replay');
  assertIdentity(smoke.client, await smoke.client.ensureConnected());
  expect(smoke.sink.messages.map((message) => message.id)).toEqual(ids);
}
