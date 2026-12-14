/** Each connection's session lists, settings and commands, held from setup until the session leaves. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PINNED_PROTOCOL_VERSION } from '@qlan-ro/mainframe-types';
import { AcpFacadeClient } from '../../src/acp-client';
import { FakeSocket } from '../fake-socket';
import { runtime } from '../runtime';

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

const effort = (current: string, offered = ['low', 'high']) => ({
  configId: 'effort',
  name: 'Effort',
  type: 'select',
  currentValue: current,
  options: offered.map((value) => ({ value, name: value })),
});
const plan = (on: boolean) => ({ configId: 'plan', name: 'Plan mode', type: 'boolean', currentValue: on });
const command = (name: string) => ({ type: 'command', name, description: name });
const notFound = { code: -32002, message: 'Session not found', data: { sessionId: 'chat-1' } };

function peer() {
  const sockets: FakeSocket[] = [];
  const client = new AcpFacadeClient(
    {
      url: () => 'ws://fictional.invalid',
      createSocket: () => sockets[sockets.push(new FakeSocket()) - 1]!,
      clientInfo: { name: 'test', version: '1' },
    },
    runtime,
  );
  const socket = () => sockets.at(-1)!;
  const lastId = () => (socket().sent.at(-1) as { id: number }).id;
  const reply = (result: unknown) => socket().receive({ jsonrpc: '2.0', id: lastId(), result });
  const connect = async () => {
    const connecting = client.connect();
    socket().open();
    await Promise.resolve();
    reply({ protocolVersion: PINNED_PROTOCOL_VERSION, info: { name: 'd', version: '1' }, capabilities: DELETES });
    await connecting;
  };
  const refuse = (error: object) => socket().receive({ jsonrpc: '2.0', id: lastId(), error });
  const send = (sessionId: string, update: object) =>
    socket().receive({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });
  const update = (configOptions: unknown[], sessionId = 'chat-1') =>
    send(sessionId, { sessionUpdate: 'config_option_update', configOptions });
  const updateCommands = (availableCommands: unknown[], sessionId = 'chat-1') =>
    send(sessionId, { sessionUpdate: 'available_commands_update', availableCommands });
  const resume = async (configOptions: unknown[], availableCommands?: unknown[], sessionId = 'chat-1') => {
    const resuming = client.resume({ sessionId, cwd: '/garden' });
    reply({ configOptions, ...(availableCommands && { availableCommands }) });
    await resuming;
  };
  const values = (sessionId = 'chat-1') => client.config.get(sessionId)?.map((option) => option.currentValue);
  const names = (sessionId = 'chat-1') => client.commands.get(sessionId)?.map((listed) => listed.name);
  return { client, socket, lastId, reply, refuse, connect, update, updateCommands, resume, values, names };
}

const DELETES = { session: { delete: {} } };

it('shows a change made on one connection on every connection where the session is active', async () => {
  const [desktop, phone] = [peer(), peer()];
  for (const window of [desktop, phone]) {
    await window.connect();
    await window.resume([effort('low'), plan(false)]);
  }

  const setting = desktop.client.setConfigOption('chat-1', 'effort', 'high');
  expect(desktop.socket().sent.at(-1)).toMatchObject({
    method: 'session/set_config_option',
    params: { sessionId: 'chat-1', configId: 'effort', type: 'id', value: 'high' },
  });
  const changed = [effort('high'), plan(false)];
  desktop.update(changed);
  phone.update(changed);
  desktop.reply({ configOptions: changed });
  await setting;

  expect(desktop.values()).toEqual(['high', false]);
  expect(phone.values()).toEqual(['high', false]);
});

it('takes each setup reply’s list, and a setter reply never undoes a later update', async () => {
  const window = peer();
  await window.connect();
  const created = window.client.newSession({ cwd: '/garden' });
  window.reply({ sessionId: 'chat-1', configOptions: [effort('low')] });
  await created;
  expect(window.values()).toEqual(['low']);

  const setting = window.client.setConfigOption('chat-1', 'effort', 'high');
  window.reply({ configOptions: [effort('high'), plan(false)] });
  window.update([effort('high'), plan(true)]);
  await setting;
  expect(window.values()).toEqual(['high', true]);

  window.update([plan(true)]);
  expect(window.values()).toEqual([true]);
  await window.resume([effort('low')]);
  expect(window.values()).toEqual(['low']);
});

type Window = ReturnType<typeof peer>;

it.each<[string, 'kept' | 'dropped', (window: Window) => Promise<unknown>]>([
  ['a new connection', 'dropped', (window) => window.connect()],
  ['a detach', 'kept', async (window) => window.client.detach('chat-1')],
  [
    'a close',
    'kept',
    async (window) => {
      const closing = window.client.closeSession('chat-1');
      window.reply({});
      await closing;
    },
  ],
  [
    'a close the daemon answers as an unknown session',
    'kept',
    async (window) => {
      const closing = window.client.closeSession('chat-1');
      window.refuse(notFound);
      await closing;
    },
  ],
  [
    'a delete',
    'kept',
    async (window) => {
      const deleting = window.client.deleteSession('chat-1');
      window.reply({});
      await deleting;
    },
  ],
  [
    'a setter refused because the session is not active here',
    'kept',
    async (window) => {
      const setting = window.client.setConfigOption('chat-1', 'plan', true);
      window.refuse(notFound);
      await expect(setting).rejects.toMatchObject({ code: -32002 });
    },
  ],
])(
  'drops both lists after %s, until the session is set up again; other sessions’ are %s',
  async (_case, others, leave) => {
    const window = peer();
    await window.connect();
    await window.resume([effort('low')], [command('review')]);
    await window.resume([plan(true)], [], 'chat-2');
    const notified = { config: vi.fn(), commands: vi.fn() };
    window.client.config.subscribe(notified.config);
    window.client.commands.subscribe(notified.commands);

    await leave(window);

    expect([window.values(), window.names()]).toEqual([undefined, undefined]);
    expect(notified.config).toHaveBeenCalled();
    expect(notified.commands).toHaveBeenCalled();
    expect([window.values('chat-2'), window.names('chat-2')]).toEqual(
      others === 'kept' ? [[true], []] : [undefined, undefined],
    );
    window.update([effort('high')]);
    window.updateCommands([command('late')]);
    expect([window.values(), window.names()]).toEqual([undefined, undefined]);

    await window.resume([effort('high')], [command('compact')]);
    expect([window.values(), window.names()]).toEqual([['high'], ['compact']]);
  },
);

it('keeps both lists when the daemon refuses a close for any other reason', async () => {
  const window = peer();
  await window.connect();
  await window.resume([effort('low')], [command('review')]);

  const closing = window.client.closeSession('chat-1');
  window.refuse({ code: -32603, message: 'close failed' });

  await expect(closing).rejects.toMatchObject({ code: -32603 });
  expect([window.values(), window.names()]).toEqual([['low'], ['review']]);
});
