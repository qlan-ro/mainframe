/** A new chat's draft settings over `session/set_config_option`, from the list `session/new` returned. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { SessionConfigOption, SessionConfigValue } from '@qlan-ro/mainframe-types';

const client = vi.hoisted(() => ({
  ensureConnected: vi.fn(async () => undefined),
  setConfigOption: vi.fn<(sessionId: string, configId: string, value: unknown) => Promise<unknown>>(),
}));
vi.mock('../acp-clients', () => ({ getAcpFacadeClient: vi.fn(() => client) }));

import { RpcError } from '@qlan-ro/mainframe-client-core';
import { getAcpFacadeClient } from '../acp-clients';
import { applySetupConfig, rememberSetupConfig } from '../acp-session-config';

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
const sent = () => client.setConfigOption.mock.calls;

beforeEach(() => vi.clearAllMocks());

it('sends only what the draft changes, on the adapter’s connection, and then forgets the list', async () => {
  rememberSetupConfig('chat-new', list('low', true));
  client.setConfigOption.mockResolvedValueOnce(list('high', true));

  await applySetupConfig('codex', 'chat-new', WANTED);

  expect(getAcpFacadeClient).toHaveBeenCalledWith('codex');
  expect(client.ensureConnected).toHaveBeenCalledBefore(client.setConfigOption);
  expect(sent()).toEqual([['chat-new', 'effort', 'high']]);
  await expect(applySetupConfig('codex', 'chat-new', WANTED)).rejects.toThrow(/No session settings/);
});

it('a retry after a refusal starts from the last list it heard', async () => {
  rememberSetupConfig('chat-retry', list('low', false));
  client.setConfigOption
    .mockResolvedValueOnce(list('high', false))
    .mockRejectedValueOnce(new RpcError(-32602, 'Plan mode is not available'));
  await expect(applySetupConfig('claude', 'chat-retry', WANTED)).rejects.toThrow('Plan mode is not available');

  client.setConfigOption.mockResolvedValueOnce(list('high', true));
  await applySetupConfig('claude', 'chat-retry', WANTED);
  expect(sent()).toEqual([
    ['chat-retry', 'effort', 'high'],
    ['chat-retry', 'plan', true],
    ['chat-retry', 'plan', true],
  ]);
});
