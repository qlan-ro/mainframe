/** The pin notices' buttons through the real Sonner toaster: a retry that fails at once must not lose its toast (#627). */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { Toaster } from '@/components/ui/sonner';
import { pinChat } from '@/lib/api/chats';
import { resetSessionListLoadState, type ListOutcome } from '../../runtime/list-load-state';
import { setChatPinned } from '../pin-chat-action';

vi.mock('@/lib/api/chats');

beforeEach(() => {
  vi.useFakeTimers();
  resetSessionListLoadState();
});
afterEach(() => vi.useRealTimers());

/** Sonner raises and dismisses on timers, then unmounts a removed toast 200 ms after it renders as removed. */
const settle = async () => {
  for (let step = 0; step < 3; step++) await act(async () => vi.advanceTimersByTime(250));
};

async function press(name: string) {
  await act(async () => fireEvent.click(screen.getByRole('button', { name })));
  await settle();
}

it('keeps one notice usable through failures that answer at once, and clears it when the pin and refresh land', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const outcomes: ListOutcome[] = ['failed', 'failed', 'refreshed'];
  const refresh = vi.fn(async () => outcomes.shift()!);
  vi.mocked(pinChat)
    .mockRejectedValueOnce(new Error('HTTP 500'))
    .mockRejectedValueOnce(new Error('HTTP 500'))
    .mockResolvedValue({} as Chat);
  render(<Toaster />);

  await act(() => setChatPinned({ port: 1, chatId: 'chat-1', pinned: true, refresh }));
  await settle();
  expect(screen.getByText('Couldn’t pin the session')).toBeInTheDocument();

  await press('Try again');
  expect(screen.getByText('Couldn’t pin the session')).toBeInTheDocument();

  await press('Try again');
  expect(screen.queryByText('Couldn’t pin the session')).toBeNull();
  expect(screen.getByText('Session pinned')).toBeInTheDocument();

  await press('Refresh');
  expect(screen.getByText('Session pinned')).toBeInTheDocument();

  await press('Refresh');
  expect(screen.queryByText('Session pinned')).toBeNull();
  expect(pinChat).toHaveBeenCalledTimes(3);
  expect(refresh).toHaveBeenCalledTimes(3);
});
