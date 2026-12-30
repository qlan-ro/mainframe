import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ getEnvKeys: vi.fn(), fillEnvKey: vi.fn(), skipEnvKey: vi.fn() }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../lib/api', () => api);

import { EnvKeyStrip } from '../EnvKeyStrip';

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
  fireEvent.click(screen.getByTestId('chat-env-key-save'));
  await waitFor(() => expect(screen.getByTestId('chat-env-key-save')).toHaveProperty('disabled', false));
  fireEvent.click(screen.getByTestId('chat-env-key-save'));
  await waitFor(() => expect(screen.queryByTestId('chat-env-key')).toBeNull());
  expect(api.fillEnvKey).toHaveBeenLastCalledWith('env-1', 'made-up-value-7431');
});
