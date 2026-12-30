import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getEnvKeys: vi.fn(), fillEnvKey: vi.fn(), skipEnvKey: vi.fn() }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../lib/api', () => ({ ...api, ApiRequestError }));

import { useToastStore } from '../../../store/toast';
import { useChatsStore } from '../../../store/chats';
import { EnvKeyStrip, TaskEnvKeyStrips } from '../EnvKeyStrip';

const chat = (displayStatus: Chat['displayStatus']) => ({ id: 'c1', adapterId: 'claude', displayStatus }) as Chat;

it('takes the key a waiting chat needs, and goes once it is saved', async () => {
  api.getEnvKeys.mockResolvedValue([{ id: 'env-1', chatId: 'c1', name: 'POSTBOX_KEY', git: true }]);
  api.fillEnvKey.mockRejectedValueOnce(new Error('Git keeps .env.local')).mockResolvedValue(undefined);
  const { rerender } = render(<EnvKeyStrip chat={chat('idle')} />);
  expect(api.getEnvKeys).not.toHaveBeenCalled();

  rerender(<EnvKeyStrip chat={chat('waiting')} />);
  const field = await screen.findByTestId('chat-env-key-value');
  expect(screen.getByTestId('chat-env-key').textContent).toContain('Fill in POSTBOX_KEY');
  fireEvent.change(field, { target: { value: 'made-up-value-7431' } });
  rerender(<EnvKeyStrip chat={{ ...chat('waiting'), updatedAt: 'the turn ended' }} />);
  await waitFor(() => expect(api.getEnvKeys).toHaveBeenCalledTimes(2));
  expect(screen.getByTestId('chat-env-key-value')).toHaveProperty('value', 'made-up-value-7431');
  fireEvent.click(screen.getByTestId('chat-env-key-save'));
  await waitFor(() => expect(screen.getByTestId('chat-env-key-save')).toHaveProperty('disabled', false));
  fireEvent.click(screen.getByTestId('chat-env-key-save'));
  await waitFor(() => expect(screen.queryByTestId('chat-env-key')).toBeNull());
  expect(api.fillEnvKey).toHaveBeenLastCalledWith('env-1', 'made-up-value-7431');
});

it('goes and says that the key is saved when only the agent could not be told', async () => {
  const text = 'The key is saved in .env.local, but the agent didn’t go on. Tell it to continue.';
  api.getEnvKeys.mockResolvedValue([{ id: 'env-1', chatId: 'c1', name: 'POSTBOX_KEY', git: true }]);
  api.fillEnvKey.mockRejectedValueOnce(new ApiRequestError(text, [], 409, 'agent_not_told'));
  render(<EnvKeyStrip chat={chat('waiting')} />);
  fireEvent.change(await screen.findByTestId('chat-env-key-value'), { target: { value: 'made-up-value-7431' } });
  fireEvent.click(screen.getByTestId('chat-env-key-save'));
  await waitFor(() => expect(screen.queryByTestId('chat-env-key')).toBeNull());
  expect(useToastStore.getState().message).toBe(text);
});

it('takes the key a task of the open session needs, and names the task', async () => {
  const delegation = { taskId: 't1', role: 'general', status: 'waiting' };
  const task = { ...chat('waiting'), id: 'c2', title: 'Run the tests', parentChatId: 'c1', delegation } as Chat;
  useChatsStore.setState({ chats: [{ ...chat('working'), delegatedWaiting: true }, task] });
  api.getEnvKeys.mockClear();
  api.getEnvKeys.mockResolvedValue([{ id: 'env-2', chatId: 'c2', name: 'POSTBOX_KEY', git: true }]);
  render(<TaskEnvKeyStrips chatId="c1" />);
  const card = await screen.findByTestId('chat-env-key');
  expect(card.textContent).toContain('Fill in POSTBOX_KEYFor Run the tests');
  expect(api.getEnvKeys.mock.calls).toEqual([['c2']]);
});
