/** Stopping one item of a session's work: only what this connection was told it can stop, and only its end confirms the stop. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PINNED_PROTOCOL_VERSION } from '@qlan-ro/mainframe-types';
import { AcpFacadeClient } from '../src/acp-client';
import { StaleWorkTarget, WORK_STOP_CONFIRM_MS, type WorkTarget, type WorkTask } from '../src/acp-work-stop';
import { FakeSocket } from './fake-socket';
import { runtime } from './runtime';

const ROOT = 'chat-1';
const child = (id: string) => `${ROOT}/agent/toolu_${id}`;
const mf = (fields: object) => ({ '_mainframe.dev': fields });

let client: AcpFacadeClient;
let sockets: FakeSocket[];

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  sockets = [];
  client = new AcpFacadeClient(
    {
      url: () => 'ws://fictional.invalid',
      createSocket: () => sockets[sockets.push(new FakeSocket()) - 1]!,
      clientInfo: { name: 'test', version: '1' },
    },
    runtime,
  );
});
afterEach(() => {
  client.disconnect();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function connect(): Promise<FakeSocket> {
  const connecting = client.connect();
  const socket = sockets.at(-1)!;
  socket.open();
  await Promise.resolve();
  const { id } = socket.sent[0] as { id: number };
  socket.receive({
    jsonrpc: '2.0',
    id,
    result: { protocolVersion: PINNED_PROTOCOL_VERSION, info: { name: 'd', version: '1' } },
  });
  await connecting;
  socket.sent.length = 0;
  return socket;
}

const send = (socket: FakeSocket, sessionId: string, update: object) =>
  socket.receive({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });

/** A background agent as the daemon shows it: its launch, the child, the launch's link to it, then its `cancel`. */
function launch(socket: FakeSocket, id: string, { linked = true, cancellable = true } = {}) {
  const call = `tool:toolu_${id}`;
  send(socket, ROOT, {
    sessionUpdate: 'tool_call_update',
    toolCallId: call,
    title: `Agent ${id}`,
    status: 'completed',
    _meta: mf({ created: true, subagent: true, sourceToolCallId: `toolu_${id}` }),
  });
  send(socket, ROOT, {
    sessionUpdate: 'subagent_update',
    sessionId: child(id),
    title: id,
    state: { state: 'running' },
  });
  if (linked) {
    send(socket, ROOT, {
      sessionUpdate: 'tool_call_content_chunk',
      toolCallId: call,
      content: { type: 'session', sessionId: child(id) },
    });
  }
  if (cancellable)
    send(socket, ROOT, { sessionUpdate: 'subagent_update', sessionId: child(id), capabilities: { cancel: {} } });
}

/** An agent after a resume that sent no history: its child offers the stop and names its task, and no launch names it. */
function resumed(socket: FakeSocket, id: string) {
  send(socket, ROOT, { sessionUpdate: 'subagent_update', sessionId: child(id), state: { state: 'running' } });
  send(socket, ROOT, {
    sessionUpdate: 'subagent_update',
    sessionId: child(id),
    capabilities: { cancel: {} },
    _meta: mf({ backgroundTask: { taskId: `task-${id}`, kind: 'agent' } }),
  });
}

/** A shell and a workflow of the chat, agents A, B and E, a shell agent A runs, and agents that offer no stop. */
async function announced(): Promise<FakeSocket> {
  const socket = await connect();
  send(socket, ROOT, {
    sessionUpdate: 'terminal_update',
    terminalId: 'bash-1',
    command: 'npm test',
    capabilities: { cancel: {} },
  });
  send(socket, ROOT, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'task:wf-1',
    title: 'Release checks',
    status: 'in_progress',
    capabilities: { cancel: {} },
    _meta: mf({ created: true, backgroundTask: { taskId: 'wf-1', kind: 'workflow' } }),
  });
  launch(socket, 'A');
  launch(socket, 'B');
  launch(socket, 'C', { linked: false });
  launch(socket, 'D', { cancellable: false });
  resumed(socket, 'E');
  send(socket, child('A'), { sessionUpdate: 'terminal_update', terminalId: 'bash-2', capabilities: { cancel: {} } });
  return socket;
}

const agent = (id: string): WorkTask => ({ id: `task-${id}`, kind: 'agent', toolUseId: `toolu_${id}` });
const cancels = (socket: FakeSocket) =>
  socket.sent.filter((frame) => /cancel$/.test((frame as { method?: string }).method ?? ''));
const flush = () => new Promise((resolve) => setTimeout(resolve));

it.each<[string, WorkTask, WorkTarget | undefined, string?]>([
  [
    'a shell, by its terminal',
    { id: 'bash-1', kind: 'bash' },
    { type: 'terminal', sessionId: ROOT, terminalId: 'bash-1' },
  ],
  [
    'a shell an agent runs, on that agent',
    { id: 'bash-2', kind: 'bash' },
    { type: 'terminal', sessionId: child('A'), terminalId: 'bash-2' },
  ],
  [
    'a workflow, by its marked tool call',
    { id: 'wf-1', kind: 'workflow' },
    { type: 'tool_call', sessionId: ROOT, toolCallId: 'task:wf-1' },
  ],
  ['an agent, by the child its launch names', agent('A'), { type: 'subagent', sessionId: child('A') }],
  [
    'an agent whose launch was never sent, by the task its child names',
    agent('E'),
    { type: 'subagent', sessionId: child('E') },
  ],
  ['nothing never announced', { id: 'bash-9', kind: 'bash' }, undefined],
  ['nothing for an agent whose launch named no child', agent('C'), undefined],
  ['nothing for a child that offers no stop', agent('D'), undefined],
  ['nothing for an agent neither a launch nor a child names', { id: 'task-A', kind: 'agent' }, undefined],
  ['nothing of another chat', { id: 'bash-1', kind: 'bash' }, undefined, 'chat-2'],
])('resolves a task to what was announced for it: %s', async (_name, task, target, root = ROOT) => {
  await announced();
  expect(client.work.targetFor(root, task)).toEqual(target);
});

it('forgets the task a child named once it withdraws the stop', async () => {
  const socket = await announced();
  const withdrawn = { sessionUpdate: 'subagent_update', sessionId: child('E'), capabilities: null };
  send(socket, ROOT, { ...withdrawn, _meta: { '_mainframe.dev': null } });
  expect(client.work.targetFor(ROOT, agent('E'))).toBeUndefined();
  send(socket, ROOT, { sessionUpdate: 'subagent_update', sessionId: child('E'), capabilities: { cancel: {} } });
  expect(client.work.targetFor(ROOT, agent('E'))).toBeUndefined();
});

it('stops one item on the session that reports it, and nothing else', async () => {
  const socket = await announced();
  const siblings = [agent('B'), { id: 'bash-1', kind: 'bash' } as const].map((task) =>
    client.work.targetFor(ROOT, task),
  );

  void client.work.stop(client.work.targetFor(ROOT, agent('A'))!);
  void client.work.stop(client.work.targetFor(ROOT, { id: 'bash-2', kind: 'bash' })!).catch(() => {});
  void client.work.stop(client.work.targetFor(ROOT, { id: 'wf-1', kind: 'workflow' })!).catch(() => {});

  expect(cancels(socket)).toEqual([
    { jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: child('A') } },
    expect.objectContaining({ method: 'terminal/cancel', params: { sessionId: child('A'), terminalId: 'bash-2' } }),
    expect.objectContaining({ method: 'tool_call/cancel', params: { sessionId: ROOT, toolCallId: 'task:wf-1' } }),
  ]);
  expect(
    [agent('B'), { id: 'bash-1', kind: 'bash' } as const].map((task) => client.work.targetFor(ROOT, task)),
  ).toEqual(siblings);
});

it.each<[string, WorkTask, object, string]>([
  [
    'a tool call that ends cancelled',
    { id: 'wf-1', kind: 'workflow' },
    { sessionUpdate: 'tool_call_update', toolCallId: 'task:wf-1', status: 'cancelled', capabilities: null },
    'stopped',
  ],
  [
    'a tool call that completed first',
    { id: 'wf-1', kind: 'workflow' },
    { sessionUpdate: 'tool_call_update', toolCallId: 'task:wf-1', status: 'completed' },
    'ended',
  ],
  [
    'a shell that exits stopped',
    { id: 'bash-1', kind: 'bash' },
    { sessionUpdate: 'terminal_update', terminalId: 'bash-1', exitStatus: { _meta: mf({ status: 'stopped' }) } },
    'stopped',
  ],
  [
    'a shell that exits completed',
    { id: 'bash-1', kind: 'bash' },
    { sessionUpdate: 'terminal_update', terminalId: 'bash-1', exitStatus: { _meta: mf({ status: 'completed' }) } },
    'ended',
  ],
])('reports an accepted stop only once the item ends: %s', async (_name, task, end, outcome) => {
  const socket = await announced();
  let settled: string | undefined;
  void client.work.stop(client.work.targetFor(ROOT, task)!).then((value) => (settled = value));
  socket.receive({ jsonrpc: '2.0', id: (cancels(socket)[0] as { id: number }).id, result: {} });
  await flush();
  expect(settled).toBeUndefined();

  send(socket, ROOT, end);
  await flush();
  expect(settled).toBe(outcome);
});

it('confirms a child’s stop by its idle state alone, and never by the notification', async () => {
  const socket = await announced();
  vi.useFakeTimers();
  const unanswered = client.work.stop(client.work.targetFor(ROOT, agent('B'))!);
  await vi.advanceTimersByTimeAsync(WORK_STOP_CONFIRM_MS);
  await expect(unanswered).resolves.toBe('unconfirmed');

  const stopped = client.work.stop(client.work.targetFor(ROOT, agent('A'))!);
  send(socket, ROOT, {
    sessionUpdate: 'subagent_update',
    sessionId: child('A'),
    state: { state: 'idle', stopReason: 'cancelled' },
  });
  await expect(stopped).resolves.toBe('stopped');
});

it.each<[string, (socket: FakeSocket) => void]>([
  [
    'its end',
    (socket) => send(socket, ROOT, { sessionUpdate: 'tool_call_update', toolCallId: 'task:wf-1', status: 'completed' }),
  ],
  [
    'its cancel being withdrawn',
    (socket) => send(socket, ROOT, { sessionUpdate: 'tool_call_update', toolCallId: 'task:wf-1', capabilities: null }),
  ],
  ['the connection closing', (socket) => socket.close()],
  ['a resume of its chat', () => void client.resume({ sessionId: ROOT, cwd: '/repo' }).catch(() => {})],
  ['its chat being detached', () => client.detach(ROOT)],
])('refuses a target after %s, and sends nothing', async (_name, change) => {
  const socket = await announced();
  const target = client.work.targetFor(ROOT, { id: 'wf-1', kind: 'workflow' })!;
  change(socket);
  await expect(client.work.stop(target)).rejects.toBeInstanceOf(StaleWorkTarget);
  expect(cancels(socket)).toEqual([]);
  expect(client.work.targetFor(ROOT, { id: 'wf-1', kind: 'workflow' })).toBeUndefined();
});

it('settles a stop the connection outlived as unconfirmed', async () => {
  const socket = await announced();
  const pending = client.work.stop(client.work.targetFor(ROOT, agent('A'))!);
  socket.close();
  await expect(pending).resolves.toBe('unconfirmed');
});

it('passes the daemon’s refusal through, unless the item’s end crossed it', async () => {
  const socket = await announced();
  const refused = client.work.stop(client.work.targetFor(ROOT, { id: 'bash-1', kind: 'bash' })!);
  const crossed = client.work.stop(client.work.targetFor(ROOT, { id: 'wf-1', kind: 'workflow' })!);
  const [shell, call] = cancels(socket) as Array<{ id: number }>;
  const error = { code: -32602, message: 'the work has ended or cannot be cancelled' };
  socket.receive({ jsonrpc: '2.0', id: shell!.id, error });
  send(socket, ROOT, { sessionUpdate: 'tool_call_update', toolCallId: 'task:wf-1', status: 'completed' });
  socket.receive({ jsonrpc: '2.0', id: call!.id, error });

  await expect(refused).rejects.toMatchObject({ code: -32602 });
  await expect(crossed).resolves.toBe('ended');
});
