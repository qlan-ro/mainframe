import { render, screen } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getPendingRequest: vi.fn(), getEnvKeys: vi.fn() }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../lib/api', () => api);
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../../SessionRow', () => ({ rowState: () => null }));

import { useChatsStore } from '../../../store/chats';
import { SessionPeekCard } from '../SessionPeekCard';

it('names the key a session waits for, not its last answer', async () => {
  useChatsStore.setState({ chats: [{ id: 'c1', lastAnswer: 'All tests pass' } as Chat] });
  api.getPendingRequest.mockResolvedValue(null);
  api.getEnvKeys.mockResolvedValue([{ id: 'env-1', chatId: 'c1', name: 'POSTBOX_KEY', git: true }]);
  render(<SessionPeekCard session={{ id: 'c1', title: 'Inventory', time: 'now', attention: true }} onOpen={vi.fn()} />);
  await screen.findByText('Fill in POSTBOX_KEY');
  expect(screen.queryByText('All tests pass')).toBeNull();
});

it('adds nothing to the time when the title says what the bot is', async () => {
  api.getPendingRequest.mockResolvedValue(null);
  api.getEnvKeys.mockResolvedValue([]);
  const session = { id: 'c1', title: 'Northwind / Coordinator', project: '', time: '2m' };
  render(<SessionPeekCard session={session} onOpen={vi.fn()} />);
  expect(await screen.findByText('2m')).toBeVisible();
});

it('names the key a task of the session waits for, and the task', async () => {
  const task = {
    id: 'c2',
    title: 'Run the tests',
    parentChatId: 'c1',
    displayStatus: 'waiting',
    delegation: { taskId: 't1', role: 'general', status: 'waiting' },
  } as Chat;
  useChatsStore.setState({ chats: [{ id: 'c1', lastAnswer: 'All tests pass' } as Chat, task] });
  api.getPendingRequest.mockResolvedValue(null);
  api.getEnvKeys.mockImplementation(async (chatId: string) => (chatId === 'c2' ? [{ name: 'POSTBOX_KEY' }] : []));
  render(<SessionPeekCard session={{ id: 'c1', title: 'Inventory', time: 'now', attention: true }} onOpen={vi.fn()} />);
  await screen.findByText('Fill in POSTBOX_KEY');
  screen.getByText('For Run the tests');
  expect(screen.queryByText('All tests pass')).toBeNull();
});
