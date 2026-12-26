import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DroppedDraft } from '../DroppedDraft';

const client = vi.hoisted(() => {
  const composer = { getState: () => ({ text: 'Already here' }), setText: vi.fn(), send: vi.fn() };
  const threads = {
    threadItems: [{ id: 'slot', remoteId: 'to', status: 'regular' }],
    switchToThread: vi.fn(),
    getState: () => ({ mainThreadId: 'slot' }),
    thread: () => ({ composer: () => composer }),
  };
  return { threads, composer };
});
vi.mock('@assistant-ui/react', () => ({
  useAui: () => client,
  useAuiState: (select: (value: typeof client) => unknown) => select(client),
}));

it('opens the destination and appends the dropped words without sending', async () => {
  render(<DroppedDraft chatId="to" text="Please read this." />);
  fireEvent.click(screen.getByRole('button', { name: 'Send it yourself' }));
  await waitFor(() => expect(client.composer.setText).toHaveBeenCalledWith('Already here\n\nPlease read this.'));
  expect(client.threads.switchToThread).toHaveBeenCalledWith('slot');
  expect(client.composer.send).not.toHaveBeenCalled();
});
