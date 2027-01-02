import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { RestoreLine, RestoreSession } from '../RestoreSession';

const { restore, reload } = vi.hoisted(() => ({ restore: vi.fn(), reload: vi.fn() }));
vi.mock('@/lib/api/chats', () => ({ unarchiveChat: restore }));
vi.mock('../runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ threads: { reload } }) }));

it('says that a message waits for the restore', () => {
  render(<RestoreLine state="idle" restore={vi.fn()} unsent />);
  expect(screen.getByRole('status')).toHaveTextContent('Restore it to send your message.');
});

it('keeps an archived session readable after a failed restore and confirms the retry', async () => {
  restore.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({});
  render(<RestoreSession chatId="old" />);
  expect(screen.getByRole('status')).toHaveTextContent('archived');
  expect(restore).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
  expect(screen.getByRole('button', { busy: true })).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Session restored')).toBeVisible();
  expect(restore).toHaveBeenLastCalledWith(1, 'old');
  expect(reload).toHaveBeenCalledOnce();
});
