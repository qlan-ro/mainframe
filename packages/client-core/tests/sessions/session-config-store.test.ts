/** Each connection's settings lists, kept from setup and setter replies and every `config_option_update`. */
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
    reply({ protocolVersion: PINNED_PROTOCOL_VERSION, info: { name: 'd', version: '1' } });
    await connecting;
  };
  const update = (configOptions: unknown[]) =>
    socket().receive({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: 'chat-1', update: { sessionUpdate: 'config_option_update', configOptions } },
    });
  const resume = async (configOptions: unknown[]) => {
    const resuming = client.resume({ sessionId: 'chat-1', cwd: '/garden' });
    reply({ configOptions });
    await resuming;
  };
  const values = () => client.config.get('chat-1')?.map((option) => option.currentValue);
  return { client, socket, lastId, reply, connect, update, resume, values };
}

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

it.each<[string, (window: ReturnType<typeof peer>) => Promise<unknown>]>([
  ['a new connection', (window) => window.connect()],
  ['a detach', async (window) => window.client.detach('chat-1')],
  [
    'a setter refused because the session is not active here',
    async (window) => {
      const setting = window.client.setConfigOption('chat-1', 'plan', true);
      window.socket().receive({
        jsonrpc: '2.0',
        id: window.lastId(),
        error: { code: -32002, message: 'Session not found', data: { sessionId: 'chat-1' } },
      });
      await expect(setting).rejects.toMatchObject({ code: -32002 });
    },
  ],
])('drops the list after %s, until the session is set up again', async (_case, leave) => {
  const window = peer();
  await window.connect();
  await window.resume([effort('low')]);
  const notified = vi.fn();
  window.client.config.subscribe(notified);

  await leave(window);

  expect(window.client.config.get('chat-1')).toBeUndefined();
  expect(notified).toHaveBeenCalled();
  await window.resume([effort('high')]);
  expect(window.values()).toEqual(['high']);
});
