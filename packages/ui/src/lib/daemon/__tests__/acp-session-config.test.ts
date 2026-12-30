/** A new chat's draft settings over `session/set_config_option`, from the list its connection holds. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat, SessionConfigOption, SessionConfigValue } from '@qlan-ro/mainframe-types';
import { SessionConfigStore, setConfigOption } from '@qlan-ro/mainframe-client-core/sessions/session-config';

vi.mock('../acp-clients', () => ({ getAcpFacadeClient: vi.fn(() => client) }));
vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn(async (_port: number, id: string) => ({ id, worktreePath: '/repo/.worktrees/new' }) as Chat),
}));

import { getAcpFacadeClient } from '../acp-clients';
import { applySetupConfig, setSessionOption } from '../acp-session-config';

const PORT = 31415;
const list = (effort: string, plan: boolean): SessionConfigOption[] => [
  {
    configId: 'effort',
    name: 'Effort',
    type: 'select',
    currentValue: effort,
    options: ['low', 'high'].map((value) => ({ value, name: value })),
  },
  { configId: 'plan', name: 'Plan', type: 'boolean', currentValue: plan },
];
const WANTED: Array<[string, SessionConfigValue]> = [
  ['effort', 'high'],
  ['fast', true],
  ['plan', true],
];
/** The desktop keeps a refusal as the raw error object, not an `RpcError`. */
const NOT_ACTIVE = { code: -32002, message: 'Session chat-new is not active on this connection' };

/** The daemon's end: each request takes the next answer, and an answer with a `code` refuses it. */
const answers: unknown[] = [];
const sent: Array<[string, SessionConfigValue]> = [];
const connection = {
  sendRequest: async (_method: string, params: unknown, onSuccess?: (result: unknown) => void) => {
    const { configId, value } = params as { configId: string; value: SessionConfigValue };
    sent.push([configId, value]);
    const answer = answers.shift();
    if ((answer as { code?: number }).code !== undefined) throw answer;
    onSuccess?.(answer);
    return answer;
  },
};
const config = new SessionConfigStore(() => () => {});
const client = {
  config,
  sessionCapabilities: null,
  ensureConnected: vi.fn(async () => undefined),
  setConfigOption: (sessionId: string, configId: string, value: SessionConfigValue) =>
    setConfigOption(connection, sessionId, configId, value, { config }),
  resume: vi.fn(async ({ sessionId }: { sessionId: string; cwd: string }) =>
    config.replace(sessionId, answers.shift()),
  ),
};

beforeEach(() => {
  vi.clearAllMocks();
  config.clear();
  answers.length = 0;
  sent.length = 0;
});

it('sends only what the draft changes, on the adapter’s connection, from the list it holds', async () => {
  config.replace('chat-new', list('low', true));
  answers.push({ configOptions: list('high', true) });

  await applySetupConfig(PORT, 'codex', 'chat-new', WANTED);

  expect(getAcpFacadeClient).toHaveBeenCalledWith('codex');
  expect(sent).toEqual([['effort', 'high']]);
  expect(client.resume).not.toHaveBeenCalled();
});

it.each([
  { name: 'a reconnect since session/new', held: undefined, refusals: [] },
  { name: 'the connection changing while the values go out', held: list('low', false), refusals: [NOT_ACTIVE] },
])('rejoins with a state-only resume after $name, then applies the draft', async ({ held, refusals }) => {
  if (held) config.replace('chat-new', held);
  answers.push(
    ...refusals,
    list('low', false),
    { configOptions: list('high', false) },
    { configOptions: list('high', true) },
  );

  await applySetupConfig(PORT, 'claude', 'chat-new', WANTED);

  expect(client.resume.mock.calls).toEqual([[{ sessionId: 'chat-new', cwd: '/repo/.worktrees/new' }]]);
  expect(sent.slice(refusals.length)).toEqual([
    ['effort', 'high'],
    ['plan', true],
  ]);
  expect(config.get('chat-new')).toEqual(list('high', true));
});

it.each<[string, () => Promise<unknown>]>([
  ['setSessionOption', () => setSessionOption('claude', 'chat-1', 'effort', 'high')],
  ['applySetupConfig', () => applySetupConfig(PORT, 'claude', 'chat-1', WANTED)],
])('%s rejects with an Error that carries the daemon’s reason and code', async (_name, change) => {
  config.replace('chat-1', list('low', false));
  answers.push({ code: -32602, message: 'High effort is not available' });
  const error = await change().catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(Error);
  expect(error).toMatchObject({ code: -32602, message: 'High effort is not available' });
});

it('a retry after a refusal starts from the last list it heard', async () => {
  config.replace('chat-retry', list('low', false));
  answers.push({ configOptions: list('high', false) }, { code: -32602, message: 'Plan mode is not available' });
  await expect(applySetupConfig(PORT, 'claude', 'chat-retry', WANTED)).rejects.toMatchObject({ code: -32602 });

  answers.push({ configOptions: list('high', true) });
  await applySetupConfig(PORT, 'claude', 'chat-retry', WANTED);

  expect(sent).toEqual([
    ['effort', 'high'],
    ['plan', true],
    ['plan', true],
  ]);
});
