import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ catchUp: vi.fn() }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../lib/api', () => api);

import { CatchUpStrip } from '../CatchUpStrip';

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const chat = (days: number) => ({ id: 'c1', updatedAt: ago(0), lastWrittenAt: ago(days) }) as Chat;
const text = () => screen.getByTestId('chat-catch-up').textContent;

it('says when the chat was last used, and catches up only on a press', async () => {
  api.catchUp.mockResolvedValueOnce(null).mockResolvedValueOnce({ open: 'The PDF' });
  const { rerender } = render(<CatchUpStrip chat={chat(22)} />);
  expect(text()).toBe('Last used 3 weeks agoCatch me up');
  expect(api.catchUp).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('chat-catch-up-ask'));
  await waitFor(() => expect(text()).toBe('Couldn’t catch you upTry again'));
  fireEvent.click(screen.getByTestId('chat-catch-up-ask'));
  await waitFor(() => expect(text()).toBe('Where this standsHideOpenThe PDF'));
  expect(api.catchUp).toHaveBeenLastCalledWith('c1');

  rerender(<CatchUpStrip chat={chat(0)} />);
  expect(screen.queryByTestId('chat-catch-up')).toBeNull();
});
