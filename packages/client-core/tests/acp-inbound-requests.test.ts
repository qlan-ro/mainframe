/** Each request the daemon sends is answered exactly once: by the user, by its withdrawal, or with an error. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PINNED_PROTOCOL_VERSION } from '@qlan-ro/mainframe-types';
import { AcpFacadeClient } from '../src/acp-client';
import { FakeSocket } from './fake-socket';
import { runtime } from './runtime';

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

function setup(forms: boolean) {
  const sockets: FakeSocket[] = [];
  const createSocket = () => {
    sockets.push(new FakeSocket());
    return sockets.at(-1)!;
  };
  const client = new AcpFacadeClient(
    { url: () => 'ws://fictional.invalid', createSocket, clientInfo: { name: 'test', version: '1' }, forms },
    runtime,
  );
  const connect = async () => {
    const connecting = client.connect();
    const socket = sockets.at(-1)!;
    socket.open();
    await Promise.resolve();
    const id = (socket.sent[0] as { id: number }).id;
    socket.receive({
      jsonrpc: '2.0',
      id,
      result: { protocolVersion: PINNED_PROTOCOL_VERSION, info: { name: 'd', version: '1' } },
    });
    await connecting;
    socket.sent.length = 0;
    return socket;
  };
  return { client, connect };
}

const PERMISSION = {
  sessionId: 'chat',
  title: 'Allow Bash to run?',
  options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
};
const FORM = {
  mode: 'form',
  sessionId: 'chat',
  message: 'Pick one',
  requestedSchema: { type: 'object', properties: { pick: { type: 'string' } } },
};
const request = (socket: FakeSocket, id: string, method: string, params: unknown) =>
  socket.receive({ jsonrpc: '2.0', id, method, params });
const withdraw = (socket: FakeSocket, requestId: string) =>
  socket.receive({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId } });

it.each<[string, forms: boolean, method: string, params: unknown, code: number]>([
  ['an unknown method', true, 'fs/read_text_file', { path: '/x' }, -32601],
  ['a form, on a client that renders none', false, 'elicitation/create', FORM, -32601],
  ['a URL elicitation', true, 'elicitation/create', { ...FORM, mode: 'url', url: 'https://x.invalid' }, -32602],
  ['a malformed permission request', true, 'session/request_permission', { sessionId: 'chat' }, -32602],
])('answers %s with error %i and shows nothing', async (_name, forms, method, params, code) => {
  const { client, connect } = setup(forms);
  const socket = await connect();
  const shown = vi.fn();
  client.onPermissionRequest(shown);
  client.onElicitationRequest(shown);

  request(socket, 'r1', method, params);

  expect(socket.sent).toEqual([{ jsonrpc: '2.0', id: 'r1', error: { code, message: expect.any(String) } }]);
  expect(shown).not.toHaveBeenCalled();
});

it.each([
  ['permission', 'session/request_permission', PERMISSION, { outcome: { outcome: 'cancelled' } }],
  ['form', 'elicitation/create', FORM, { action: 'cancel' }],
])('answers a withdrawn %s as cancelled once and drops the late answer', async (kind, method, params, cancelled) => {
  const { client, connect } = setup(true);
  const socket = await connect();
  const shown = vi.fn();
  const withdrawn = vi.fn();
  client.onPermissionRequest(shown);
  client.onElicitationRequest(shown);
  client.onRequestCancelled(withdrawn);

  request(socket, 'gate-1', method, params);
  expect(shown).toHaveBeenCalledExactlyOnceWith('gate-1', expect.objectContaining({ sessionId: 'chat' }));
  withdraw(socket, 'gate-1');
  withdraw(socket, 'gate-1');
  if (kind === 'permission')
    client.respondPermission('gate-1', { outcome: { outcome: 'selected', optionId: 'allow-once' } });
  else client.respondElicitation('gate-1', { action: 'accept', content: { pick: 'A' } });

  expect(socket.sent).toEqual([{ jsonrpc: '2.0', id: 'gate-1', result: cancelled }]);
  expect(withdrawn).toHaveBeenCalledExactlyOnceWith('chat', 'gate-1');
});

it('ignores the withdrawal of a request it already answered, and of one it never got', async () => {
  const { client, connect } = setup(true);
  const socket = await connect();
  const withdrawn = vi.fn();
  client.onRequestCancelled(withdrawn);

  request(socket, 'gate-1', 'elicitation/create', FORM);
  client.respondElicitation('gate-1', { action: 'decline' });
  withdraw(socket, 'gate-1');
  withdraw(socket, 'gate-2');

  expect(socket.sent).toEqual([{ jsonrpc: '2.0', id: 'gate-1', result: { action: 'decline' } }]);
  expect(withdrawn).not.toHaveBeenCalled();
});

it('answers a request only on the connection that carried it', async () => {
  const { client, connect } = setup(true);
  const first = await connect();
  const dismissed = vi.fn();
  client.onRequestCancelled(dismissed);
  request(first, 'gate-1', 'session/request_permission', PERMISSION);
  request(first, 'gate-2', 'elicitation/create', FORM);
  first.close();
  expect(first.sent).toEqual([]);
  expect(dismissed.mock.calls).toEqual([
    ['chat', 'gate-1'],
    ['chat', 'gate-2'],
  ]);
  const second = await connect();
  const answer = { outcome: { outcome: 'selected' as const, optionId: 'allow-once' } };

  client.respondPermission('gate-1', answer);
  expect(second.sent).toEqual([]);

  request(second, 'gate-1', 'session/request_permission', PERMISSION);
  client.respondPermission('gate-1', answer);
  expect(second.sent).toEqual([{ jsonrpc: '2.0', id: 'gate-1', result: answer }]);
});

it('dismisses the detached chat and its child without answering or discarding another chat’s form', async () => {
  const { client, connect } = setup(true);
  const socket = await connect();
  const dismissed = vi.fn();
  client.onRequestCancelled(dismissed);
  socket.receive({
    jsonrpc: '2.0',
    method: 'session/update',
    params: { sessionId: 'chat', update: { sessionUpdate: 'subagent_update', sessionId: 'child', cwd: '/repo' } },
  });
  request(socket, 'gate-1', 'session/request_permission', PERMISSION);
  request(socket, 'gate-2', 'elicitation/create', { ...FORM, sessionId: 'child' });
  request(socket, 'gate-3', 'elicitation/create', { ...FORM, sessionId: 'other' });

  client.detach('chat');
  expect(dismissed.mock.calls).toEqual([
    ['chat', 'gate-1'],
    ['child', 'gate-2'],
  ]);
  client.respondElicitation('gate-3', { action: 'decline' });
  expect(socket.sent).toEqual([
    expect.objectContaining({ method: '_mainframe.dev/session_detach' }),
    { jsonrpc: '2.0', id: 'gate-3', result: { action: 'decline' } },
  ]);
});
